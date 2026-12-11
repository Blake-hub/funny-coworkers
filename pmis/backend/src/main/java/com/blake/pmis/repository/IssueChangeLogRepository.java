package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueChangeLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface IssueChangeLogRepository extends JpaRepository<IssueChangeLog, Long> {
    List<IssueChangeLog> findByIssueIdOrderByTimestampDesc(Long issueId);
    void deleteByIssueId(Long issueId);
}
