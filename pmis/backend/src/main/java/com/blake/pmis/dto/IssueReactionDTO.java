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
public class IssueReactionDTO {
    private Long id;
    private Long issueId;
    private String emoji;
    private Long userId;
    private String userName;
    private LocalDateTime createdAt;
}
