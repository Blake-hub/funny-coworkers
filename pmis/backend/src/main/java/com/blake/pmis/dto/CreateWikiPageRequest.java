package com.blake.pmis.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateWikiPageRequest {

    @NotBlank(message = "Title is required")
    @Size(max = 200, message = "Title must be less than 200 characters")
    private String title;

    @Size(max = 2000000, message = "Content must be less than 2000000 characters")
    private String contentHtml;

    @Size(max = 2000000, message = "Content must be less than 2000000 characters")
    private String contentJson;

    private Long parentPageId;

    private Long folderId;

    @Builder.Default
    private Boolean isPublished = false;

    private Long teamId;

    // Document-level visibility; null falls back to the folder default
    private String visibility;
}
