package com.blake.pmis.retro.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Builder;

import java.util.List;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class CreateBoardRequest {

    @NotBlank(message = "Title is required")
    @Size(max = 255, message = "Title must be less than 255 characters")
    private String title;

    @Size(max = 100000, message = "Description must be less than 100000 characters")
    private String description;

    private Long teamId;

    @Size(max = 200, message = "At most 200 participants can be invited at once")
    private List<Long> participantUserIds;
}
