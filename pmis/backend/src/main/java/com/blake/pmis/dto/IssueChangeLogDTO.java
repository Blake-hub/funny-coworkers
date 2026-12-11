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
public class IssueChangeLogDTO {
    private Long id;
    private String fieldChanged;
    private String oldValue;
    private String newValue;
    private Long userId;
    private String userName;
    private LocalDateTime timestamp;
}
