package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueReaction;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface IssueReactionRepository extends JpaRepository<IssueReaction, Long> {

    List<IssueReaction> findByIssueIdOrderByCreatedAtAsc(Long issueId);

    Optional<IssueReaction> findByIssueIdAndUserIdAndEmoji(Long issueId, Long userId, String emoji);

    void deleteByIssueId(Long issueId);
}
