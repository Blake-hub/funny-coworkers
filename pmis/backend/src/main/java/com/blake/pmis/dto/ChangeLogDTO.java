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
public class ChangeLogDTO {
    private Long id;
    private String entityType;
    private Long entityId;
    private String action;
    private String fieldName;
    private String oldValue;
    private String newValue;
    private String oldDisplay;
    private String newDisplay;
    private Long versionId;
    private Long userId;
    private String userName;
    private LocalDateTime changedAt;
}
