package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueLabelAssignment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface IssueLabelAssignmentRepository extends JpaRepository<IssueLabelAssignment, Long> {
    List<IssueLabelAssignment> findByIssueId(Long issueId);
    List<IssueLabelAssignment> findByLabelId(Long labelId);
    Optional<IssueLabelAssignment> findByIssueIdAndLabelId(Long issueId, Long labelId);
    boolean existsByIssueIdAndLabelId(Long issueId, Long labelId);
    void deleteByIssueId(Long issueId);
    void deleteByLabelId(Long labelId);
}
