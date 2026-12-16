package com.blake.pmis.patent.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/** Creator edit request (allowed only while status is SUBMITTED). */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UpdatePatentRequest {

    @NotBlank
    @Size(max = 255, message = "Title must be less than 255 characters")
    private String title;

    @NotEmpty
    @Size(max = 50, message = "At most 50 inventors are allowed")
    private List<@Size(max = 100, message = "Each inventor name must be less than 100 characters") String> inventors;
}
