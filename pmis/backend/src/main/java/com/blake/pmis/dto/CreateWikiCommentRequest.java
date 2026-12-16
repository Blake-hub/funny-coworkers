package com.blake.pmis.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateWikiCommentRequest {

    @NotNull(message = "Wiki page ID is required")
    private Long wikiPageId;

    @NotBlank(message = "Comment content is required")
    @Size(max = 50000, message = "Comment must be less than 50000 characters")
    private String content;
}