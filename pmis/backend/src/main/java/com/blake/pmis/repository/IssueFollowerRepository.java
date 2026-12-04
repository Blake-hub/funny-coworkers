package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueFollower;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface IssueFollowerRepository extends JpaRepository<IssueFollower, Long> {
    Optional<IssueFollower> findByIssueIdAndUserId(Long issueId, Long userId);

    boolean existsByIssueIdAndUserId(Long issueId, Long userId);

    long countByIssueId(Long issueId);

    @Query("SELECT f.issueId FROM IssueFollower f WHERE f.userId = :userId")
    List<Long> findIssueIdsByUserId(@Param("userId") Long userId);

    void deleteByIssueId(Long issueId);
}
