package com.blake.pmis.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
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

    @NotBlank(message = "Title is required")
    @Size(max = 255, message = "Title must be less than 255 characters")
    private String title;

    @Size(max = 100000, message = "Description must be less than 100000 characters")
    private String description;

    private Integer statusId;
    private Long assigneeId;
    private Long reporterId;
    private Integer priorityId;
    private LocalDate dueDate;
    private String conflictResolution;
}
