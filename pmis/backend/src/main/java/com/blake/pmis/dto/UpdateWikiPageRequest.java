package com.blake.pmis.dto;

import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UpdateWikiPageRequest {

    @Size(max = 200, message = "Title must be less than 200 characters")
    private String title;

    @Size(max = 2000000, message = "Content must be less than 2000000 characters")
    private String contentHtml;

    @Size(max = 2000000, message = "Content must be less than 2000000 characters")
    private String contentJson;

    private Long parentPageId;

    private Long folderId;

    private Boolean isPublished;

    private Long teamId;

    // Document-level visibility; when present it overrides the folder default
    private String visibility;
}
