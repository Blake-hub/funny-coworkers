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
public class IssueLinkDTO {
    private Long id;
    private Long issueId;
    private String issueKey;
    private String issueTitle;
    private Integer issueStatusId;
    private String relationType;
    /** True when the requested issue is the source side of the link. */
    private Boolean outgoing;
    private Long createdBy;
    private LocalDateTime createdAt;
}
