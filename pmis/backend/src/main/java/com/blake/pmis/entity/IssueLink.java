package com.blake.pmis.entity;

import jakarta.persistence.*;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

@Entity
@Table(name = "issue_link")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class IssueLink {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "from_issue_id", nullable = false)
    private Long fromIssueId;

    @Column(name = "to_issue_id", nullable = false)
    private Long toIssueId;

    @Column(name = "relation_type", nullable = false, length = 20)
    private String relationType;

    @Column(name = "created_by")
    private Long createdBy;

    @Column(name = "created_at", nullable = false)
    private LocalDateTime createdAt;

    @PrePersist
    protected void onCreate() {
        createdAt = LocalDateTime.now();
    }
}
