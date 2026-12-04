package com.blake.pmis.entity;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * Historical issue keys. Every key an issue has ever had is kept here so old
 * human-readable URLs can always be resolved to the current issue.
 */
@Entity
@Table(name = "issue_keys")
@Data
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class IssueKey {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "issue_id", nullable = false)
    private Long issueId;

    @Column(name = "team_id", nullable = false)
    private Long teamId;

    @Column(nullable = false, length = 50)
    private String identifier;

    @Column(nullable = false)
    private Integer number;

    @Column(name = "is_current", nullable = false)
    private Boolean isCurrent;

    @Column(name = "valid_from", nullable = false)
    private LocalDateTime validFrom;

    @Column(name = "valid_to")
    private LocalDateTime validTo;

    @Column(nullable = false, length = 30)
    private String reason;
}
