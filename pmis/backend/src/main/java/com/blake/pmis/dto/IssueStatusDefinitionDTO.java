package com.blake.pmis.dto;

import jakarta.validation.constraints.Size;
import lombok.Data;
import lombok.NoArgsConstructor;
import lombok.AllArgsConstructor;
import lombok.Builder;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IssueStatusDefinitionDTO {
    private Long id;

    @Size(max = 100, message = "Name must be less than 100 characters")
    private String name;

    @Size(max = 20, message = "Color must be less than 20 characters")
    private String color;
    private Integer displayOrder;
    private Boolean isActive;
}