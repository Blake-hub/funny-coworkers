package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueLink;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface IssueLinkRepository extends JpaRepository<IssueLink, Long> {

    List<IssueLink> findByFromIssueIdOrderByCreatedAtDesc(Long fromIssueId);

    List<IssueLink> findByToIssueIdOrderByCreatedAtDesc(Long toIssueId);

    boolean existsByFromIssueIdAndToIssueIdAndRelationType(Long fromIssueId, Long toIssueId, String relationType);

    void deleteByFromIssueId(Long issueId);

    void deleteByToIssueId(Long issueId);
}
