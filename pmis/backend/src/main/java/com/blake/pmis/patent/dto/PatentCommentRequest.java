package com.blake.pmis.patent.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/** Manual comment on a patent application. */
@Data
public class PatentCommentRequest {

    @NotBlank(message = "Comment content is required")
    @Size(max = 20000, message = "Comment must be less than 20000 characters")
    private String content;
}
