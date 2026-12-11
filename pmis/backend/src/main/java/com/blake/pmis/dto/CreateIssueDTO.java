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
public class CreateIssueDTO {
    private Long projectId;
    private Long teamId;
    private String title;
    private String description;
    private Integer statusId;
    private Long assigneeId;
    private Long reporterId;
    private Integer priorityId;
    private LocalDate dueDate;
    private String conflictResolution;
}