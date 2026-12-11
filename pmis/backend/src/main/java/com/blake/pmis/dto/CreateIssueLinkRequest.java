package com.blake.pmis.dto;

import lombok.Data;

@Data
public class CreateIssueLinkRequest {
    private Long targetIssueId;
    private String relationType;
}
