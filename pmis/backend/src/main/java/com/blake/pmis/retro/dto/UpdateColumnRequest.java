package com.blake.pmis.retro.dto;

import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Builder;

@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UpdateColumnRequest {

    @Size(max = 255, message = "Name must be less than 255 characters")
    private String name;
}
