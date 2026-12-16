package com.blake.pmis.retro.dto;

import jakarta.validation.constraints.NotNull;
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
public class InviteRequest {

    @NotNull(message = "User IDs are required")
    @Size(max = 200, message = "At most 200 participants can be invited at once")
    private List<Long> userIds;
}
