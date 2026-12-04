package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueComment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface IssueCommentRepository extends JpaRepository<IssueComment, Long> {
    List<IssueComment> findByIssueIdOrderByCreatedAtAsc(Long issueId);

    @Query("SELECT DISTINCT c.issueId FROM IssueComment c WHERE c.userId = :userId")
    List<Long> findIssueIdsByUserId(@Param("userId") Long userId);

    void deleteByIssueId(Long issueId);
}
