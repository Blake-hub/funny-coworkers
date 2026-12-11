package com.blake.pmis.dto;

import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Builder;

import java.time.LocalDate;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class UpdateIssueDTO {
    private String title;
    private String description;
    private Integer statusId;
    private Long assigneeId;
    private Integer priorityId;
    private Long projectId;
    private Long teamId;
    private LocalDate dueDate;
    private Boolean clearDueDate;
    private String conflictResolution;
}