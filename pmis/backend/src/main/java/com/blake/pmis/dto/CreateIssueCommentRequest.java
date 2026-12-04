package com.blake.pmis.dto;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class CreateIssueCommentRequest {

    @NotBlank(message = "Comment content is required")
    private String content;
}
