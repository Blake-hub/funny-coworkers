package com.blake.pmis.service;

import com.blake.pmis.dto.CreateLabelRequest;
import com.blake.pmis.dto.LabelDTO;
import com.blake.pmis.entity.IssueLabelAssignment;
import com.blake.pmis.entity.LabelDefinition;
import com.blake.pmis.entity.Project;
import com.blake.pmis.entity.ProjectLabelAssignment;
import com.blake.pmis.entity.User;
import com.blake.pmis.entity.enumeration.ChangeAction;
import com.blake.pmis.entity.enumeration.ChangeEntityType;
import com.blake.pmis.repository.IssueLabelAssignmentRepository;
import com.blake.pmis.repository.IssueRepository;
import com.blake.pmis.repository.LabelDefinitionRepository;
import com.blake.pmis.repository.ProjectLabelAssignmentRepository;
import com.blake.pmis.repository.ProjectRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class LabelService {

    private final LabelDefinitionRepository labelDefinitionRepository;
    private final ProjectLabelAssignmentRepository projectLabelAssignmentRepository;
    private final ProjectRepository projectRepository;
    private final IssueLabelAssignmentRepository issueLabelAssignmentRepository;
    private final IssueRepository issueRepository;
    private final ChangeLogService changeLogService;

    @Transactional(readOnly = true)
    public List<LabelDTO> getAllLabels() {
        return labelDefinitionRepository.findAll().stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional(readOnly = true)
    public LabelDTO getLabelById(Long id) {
        LabelDefinition label = labelDefinitionRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Label not found with id: " + id));
        return convertToDTO(label);
    }

    @Transactional
    public LabelDTO createLabel(CreateLabelRequest request) {
        if (labelDefinitionRepository.existsByName(request.getName())) {
            throw new RuntimeException("Label name already exists: " + request.getName());
        }
        LabelDefinition label = LabelDefinition.builder()
                .name(request.getName())
                .color(request.getColor() != null ? request.getColor() : "#6b7280")
                .description(request.getDescription())
                .build();
        LabelDefinition savedLabel = labelDefinitionRepository.save(label);
        return convertToDTO(savedLabel);
    }

    @Transactional
    public LabelDTO updateLabel(Long id, CreateLabelRequest request) {
        LabelDefinition label = labelDefinitionRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Label not found with id: " + id));

        if (!label.getName().equals(request.getName()) && labelDefinitionRepository.existsByName(request.getName())) {
            throw new RuntimeException("Label name already exists: " + request.getName());
        }

        label.setName(request.getName());
        if (request.getColor() != null) {
            label.setColor(request.getColor());
        }
        label.setDescription(request.getDescription());

        LabelDefinition updatedLabel = labelDefinitionRepository.save(label);
        return convertToDTO(updatedLabel);
    }

    @Transactional
    public void deleteLabel(Long id) {
        if (!labelDefinitionRepository.existsById(id)) {
            throw new RuntimeException("Label not found with id: " + id);
        }
        projectLabelAssignmentRepository.deleteByLabelId(id);
        issueLabelAssignmentRepository.deleteByLabelId(id);
        labelDefinitionRepository.deleteById(id);
    }

    @Transactional(readOnly = true)
    public List<LabelDTO> getLabelsForIssue(Long issueId) {
        if (!issueRepository.existsById(issueId)) {
            throw new RuntimeException("Issue not found with id: " + issueId);
        }
        return issueLabelAssignmentRepository.findByIssueId(issueId).stream()
                .map(assignment -> labelDefinitionRepository.findById(assignment.getLabelId()).orElse(null))
                .filter(label -> label != null)
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    @Transactional
    public void assignLabelToIssue(Long issueId, Long labelId, User currentUser) {
        if (!issueRepository.existsById(issueId)) {
            throw new RuntimeException("Issue not found with id: " + issueId);
        }
        LabelDefinition label = labelDefinitionRepository.findById(labelId)
                .orElseThrow(() -> new RuntimeException("Label not found with id: " + labelId));
        if (issueLabelAssignmentRepository.existsByIssueIdAndLabelId(issueId, labelId)) {
            return;
        }
        IssueLabelAssignment assignment = IssueLabelAssignment.builder()
                .issueId(issueId)
                .labelId(labelId)
                .build();
        issueLabelAssignmentRepository.save(assignment);
        changeLogService.record(ChangeEntityType.ISSUE, issueId, ChangeAction.CREATE, "labels",
                null, null, null, label.getName(), null, currentUser != null ? currentUser.getId() : null);
    }

    @Transactional
    public void removeLabelFromIssue(Long issueId, Long labelId, User currentUser) {
        IssueLabelAssignment assignment = issueLabelAssignmentRepository
                .findByIssueIdAndLabelId(issueId, labelId)
                .orElseThrow(() -> new RuntimeException("Label assignment not found"));
        issueLabelAssignmentRepository.delete(assignment);
        String labelName = labelDefinitionRepository.findById(labelId)
                .map(LabelDefinition::getName)
                .orElse(String.valueOf(labelId));
        changeLogService.record(ChangeEntityType.ISSUE, issueId, ChangeAction.DELETE, "labels",
                null, null, labelName, null, null, currentUser != null ? currentUser.getId() : null);
    }

    @Transactional
    public void assignLabelToProject(Long projectId, Long labelId, User currentUser) {
        if (!projectRepository.existsById(projectId)) {
            throw new RuntimeException("Project not found with id: " + projectId);
        }
        LabelDefinition label = labelDefinitionRepository.findById(labelId)
                .orElseThrow(() -> new RuntimeException("Label not found with id: " + labelId));
        if (projectLabelAssignmentRepository.existsByProjectIdAndLabelId(projectId, labelId)) {
            throw new RuntimeException("Label is already assigned to this project");
        }
        ProjectLabelAssignment assignment = ProjectLabelAssignment.builder()
                .projectId(projectId)
                .labelId(labelId)
                .build();
        projectLabelAssignmentRepository.save(assignment);
        changeLogService.record(ChangeEntityType.PROJECT, projectId, ChangeAction.CREATE, "labels",
                null, null, null, label.getName(), null, currentUser != null ? currentUser.getId() : null);
    }

    @Transactional
    public void removeLabelFromProject(Long projectId, Long labelId, User currentUser) {
        ProjectLabelAssignment assignment = projectLabelAssignmentRepository
                .findByProjectIdAndLabelId(projectId, labelId)
                .orElseThrow(() -> new RuntimeException("Label assignment not found"));
        projectLabelAssignmentRepository.delete(assignment);
        String labelName = labelDefinitionRepository.findById(labelId)
                .map(LabelDefinition::getName)
                .orElse(String.valueOf(labelId));
        changeLogService.record(ChangeEntityType.PROJECT, projectId, ChangeAction.DELETE, "labels",
                null, null, labelName, null, null, currentUser != null ? currentUser.getId() : null);
    }

    private LabelDTO convertToDTO(LabelDefinition label) {
        return LabelDTO.builder()
                .id(label.getId())
                .name(label.getName())
                .color(label.getColor())
                .description(label.getDescription())
                .createdAt(label.getCreatedAt())
                .build();
    }
}