package com.blake.pmis.dto;

import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class IssueCommentDTO {
    private Long id;
    private Long issueId;
    private Long userId;
    private String userName;
    private String content;
    private List<Long> mentionIds;
    private LocalDateTime createdAt;
}
