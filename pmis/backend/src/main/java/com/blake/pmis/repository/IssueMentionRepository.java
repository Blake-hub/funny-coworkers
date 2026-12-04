package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueMention;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface IssueMentionRepository extends JpaRepository<IssueMention, Long> {
    List<IssueMention> findByIssueIdAndSource(Long issueId, String source);

    List<IssueMention> findByCommentId(Long commentId);

    @Query("SELECT DISTINCT m.issueId FROM IssueMention m WHERE m.userId = :userId")
    List<Long> findIssueIdsByUserId(@Param("userId") Long userId);

    void deleteByIssueIdAndSource(Long issueId, String source);

    void deleteByIssueId(Long issueId);

    void deleteByCommentId(Long commentId);
}
