package com.blake.pmis.service;

import com.blake.pmis.dto.IssueAttachmentDTO;
import com.blake.pmis.entity.IssueAttachment;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.enumeration.ChangeAction;
import com.blake.pmis.entity.enumeration.ChangeEntityType;
import com.blake.pmis.entity.enumeration.Role;
import com.blake.pmis.repository.IssueAttachmentRepository;
import com.blake.pmis.repository.IssueRepository;
import com.blake.pmis.repository.UserRepository;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Issue attachments stored on the local filesystem under {app.upload.dir}/issues.
 * Metadata lives in the pre-existing issue_attachment table.
 */
@Service
@RequiredArgsConstructor
public class IssueAttachmentService {

    private final IssueAttachmentRepository attachmentRepository;
    private final IssueRepository issueRepository;
    private final UserRepository userRepository;
    private final ChangeLogService changeLogService;

    private static final long MAX_FILE_SIZE = 50L * 1024 * 1024; // 50MB per file
    private static final int MAX_ATTACHMENTS_PER_ISSUE = 20;

    @Value("${app.upload.dir:uploads}")
    private String uploadDir;

    private Path issuesRoot;

    @PostConstruct
    public void init() {
        this.issuesRoot = Paths.get(uploadDir, "issues");
        try {
            Files.createDirectories(issuesRoot);
        } catch (IOException e) {
            throw new RuntimeException("Could not create issue upload directory", e);
        }
    }

    @Transactional(readOnly = true)
    public List<IssueAttachmentDTO> getAttachments(Long issueId) {
        requireIssue(issueId);
        return attachmentRepository.findByIssueIdOrderByUploadedAtDescIdDesc(issueId).stream()
                .map(this::toDTO)
                .collect(Collectors.toList());
    }

    @Transactional
    public IssueAttachmentDTO upload(Long issueId, User uploader, MultipartFile file) {
        if (uploader == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        requireIssue(issueId);
        if (file == null || file.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "File is required");
        }
        if (file.getSize() > MAX_FILE_SIZE) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,
                    "File size exceeds the maximum limit of 50MB");
        }
        if (attachmentRepository.countByIssueId(issueId) >= MAX_ATTACHMENTS_PER_ISSUE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "An issue can have at most " + MAX_ATTACHMENTS_PER_ISSUE + " attachments");
        }

        final String original = file.getOriginalFilename();
        final String storedName = UUID.randomUUID() + extensionOf(original);
        final Path dir = issuesRoot.resolve(String.valueOf(issueId));
        try {
            Files.createDirectories(dir);
            final Path target = dir.resolve(storedName);
            Files.copy(file.getInputStream(), target, StandardCopyOption.REPLACE_EXISTING);
            IssueAttachment saved = attachmentRepository.save(IssueAttachment.builder()
                    .issueId(issueId)
                    .fileName(original != null ? original : storedName)
                    .filePath(issuesRoot.relativize(target).toString().replace('\\', '/'))
                    .fileType(file.getContentType())
                    .uploadedBy(uploader.getId())
                    .build());
            changeLogService.record(ChangeEntityType.ISSUE, issueId, ChangeAction.CREATE, "attachment",
                    null, null, null, saved.getFileName(), null, uploader.getId());
            return toDTO(saved);
        } catch (IOException e) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR,
                    "Failed to store attachment: " + e.getMessage());
        }
    }

    @Transactional
    public void delete(Long issueId, Long attachmentId, User actor) {
        if (actor == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        IssueAttachment attachment = attachmentRepository.findByIdAndIssueId(attachmentId, issueId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Attachment not found with id: " + attachmentId));
        boolean isUploader = Objects.equals(attachment.getUploadedBy(), actor.getId());
        if (!isUploader && actor.getRole() != Role.ADMIN) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the uploader can delete this attachment");
        }
        attachmentRepository.delete(attachment);
        changeLogService.record(ChangeEntityType.ISSUE, issueId, ChangeAction.DELETE, "attachment",
                null, null, attachment.getFileName(), null, null, actor.getId());
        try {
            Files.deleteIfExists(resolveStoredPath(attachment));
        } catch (IOException ignored) {
            // Metadata removal is what matters; a stray file is harmless.
        }
    }

    @Transactional(readOnly = true)
    public AttachmentFile loadAttachmentFile(Long issueId, Long attachmentId) {
        IssueAttachment attachment = attachmentRepository.findByIdAndIssueId(attachmentId, issueId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Attachment not found with id: " + attachmentId));
        Path path = resolveStoredPath(attachment);
        if (!Files.exists(path)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Attachment file missing");
        }
        String contentType = attachment.getFileType();
        return new AttachmentFile(path, attachment.getFileName(),
                contentType != null ? contentType : "application/octet-stream");
    }

    public record AttachmentFile(Path path, String fileName, String contentType) {
    }

    private Path resolveStoredPath(IssueAttachment attachment) {
        Path base = issuesRoot.toAbsolutePath().normalize();
        Path path = base.resolve(attachment.getFilePath()).normalize();
        if (!path.startsWith(base)) {
            throw new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "Invalid attachment path");
        }
        return path;
    }

    private String extensionOf(String fileName) {
        if (fileName == null) {
            return "";
        }
        int dot = fileName.lastIndexOf('.');
        return dot >= 0 ? fileName.substring(dot) : "";
    }

    private void requireIssue(Long issueId) {
        if (issueId == null || !issueRepository.existsById(issueId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Issue not found with id: " + issueId);
        }
    }

    private IssueAttachmentDTO toDTO(IssueAttachment attachment) {
        return IssueAttachmentDTO.builder()
                .id(attachment.getId())
                .issueId(attachment.getIssueId())
                .fileName(attachment.getFileName())
                .fileType(attachment.getFileType())
                .uploadedBy(attachment.getUploadedBy())
                .uploadedByName(userRepository.findById(attachment.getUploadedBy())
                        .map(User::getName).orElse(null))
                .uploadedAt(attachment.getUploadedAt())
                .build();
    }
}
