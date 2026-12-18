package com.blake.pmis.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ContentVersionDTO {
    private Long id;
    private String entityType;
    private Long entityId;
    private String contentHtml;
    private String contentJson;
    private Long createdBy;
    private String createdByName;
    private LocalDateTime createdAt;
}
