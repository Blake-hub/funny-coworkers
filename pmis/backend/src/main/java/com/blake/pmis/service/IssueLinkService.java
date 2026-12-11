package com.blake.pmis.service;

import com.blake.pmis.dto.IssueLinkDTO;
import com.blake.pmis.entity.Issue;
import com.blake.pmis.entity.IssueLink;
import com.blake.pmis.entity.User;
import com.blake.pmis.repository.IssueLinkRepository;
import com.blake.pmis.repository.IssueRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/** Relations between issues (related / blocking / duplicate / sub-issue). */
@Service
@RequiredArgsConstructor
public class IssueLinkService {

    private static final Set<String> ALLOWED_TYPES =
            Set.of("RELATED", "BLOCKED_BY", "BLOCKS", "DUPLICATE_OF", "SUB_ISSUE");

    private final IssueLinkRepository issueLinkRepository;
    private final IssueRepository issueRepository;

    @Transactional(readOnly = true)
    public List<IssueLinkDTO> getLinks(Long issueId) {
        requireIssue(issueId);
        List<IssueLinkDTO> result = new ArrayList<>();
        for (IssueLink link : issueLinkRepository.findByFromIssueIdOrderByCreatedAtDesc(issueId)) {
            result.add(toDTO(link, link.getToIssueId(), true));
        }
        for (IssueLink link : issueLinkRepository.findByToIssueIdOrderByCreatedAtDesc(issueId)) {
            result.add(toDTO(link, link.getFromIssueId(), false));
        }
        return result;
    }

    @Transactional
    public IssueLinkDTO createLink(Long issueId, Long targetIssueId, String relationType, User user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        requireIssue(issueId);
        if (targetIssueId == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Target issue is required");
        }
        if (Objects.equals(issueId, targetIssueId)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Cannot link an issue to itself");
        }
        requireIssue(targetIssueId);
        String type = relationType == null ? "" : relationType.trim().toUpperCase();
        if (!ALLOWED_TYPES.contains(type)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported relation type: " + relationType);
        }
        if (issueLinkRepository.existsByFromIssueIdAndToIssueIdAndRelationType(issueId, targetIssueId, type)) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This relation already exists");
        }
        IssueLink saved = issueLinkRepository.save(IssueLink.builder()
                .fromIssueId(issueId)
                .toIssueId(targetIssueId)
                .relationType(type)
                .createdBy(user.getId())
                .build());
        return toDTO(saved, targetIssueId, true);
    }

    @Transactional
    public void deleteLink(Long issueId, Long linkId, User user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        IssueLink link = issueLinkRepository.findById(linkId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Link not found with id: " + linkId));
        boolean onLink = Objects.equals(link.getFromIssueId(), issueId)
                || Objects.equals(link.getToIssueId(), issueId);
        if (!onLink) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Link not found with id: " + linkId);
        }
        issueLinkRepository.delete(link);
    }

    private IssueLinkDTO toDTO(IssueLink link, Long otherIssueId, boolean outgoing) {
        Issue other = issueRepository.findById(otherIssueId).orElse(null);
        String identifier = null;
        String key = null;
        String title = null;
        Integer statusId = null;
        if (other != null) {
            identifier = other.getTeamIdentifierSnapshot();
            if (identifier == null && other.getTeam() != null) {
                identifier = other.getTeam().getIdentifier();
            }
            key = identifier != null && other.getTeamIssueNumber() != null
                    ? identifier + "-" + other.getTeamIssueNumber()
                    : null;
            title = other.getTitle();
            statusId = other.getStatusId();
        }
        return IssueLinkDTO.builder()
                .id(link.getId())
                .issueId(otherIssueId)
                .issueKey(key)
                .issueTitle(title)
                .issueStatusId(statusId)
                .relationType(link.getRelationType())
                .outgoing(outgoing)
                .createdBy(link.getCreatedBy())
                .createdAt(link.getCreatedAt())
                .build();
    }

    private void requireIssue(Long issueId) {
        if (issueId == null || !issueRepository.existsById(issueId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Issue not found with id: " + issueId);
        }
    }
}
