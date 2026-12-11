package com.blake.pmis.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IssueAttachmentDTO {
    private Long id;
    private Long issueId;
    private String fileName;
    private String fileType;
    private Long uploadedBy;
    private String uploadedByName;
    private LocalDateTime uploadedAt;
}
