package com.blake.pmis.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class CreateIssueCommentRequest {

    @NotBlank(message = "Comment content is required")
    @Size(max = 50000, message = "Comment must be less than 50000 characters")
    private String content;
}
