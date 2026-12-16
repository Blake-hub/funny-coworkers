package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueAttachment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface IssueAttachmentRepository extends JpaRepository<IssueAttachment, Long> {

    List<IssueAttachment> findByIssueIdOrderByUploadedAtDescIdDesc(Long issueId);

    Optional<IssueAttachment> findByIdAndIssueId(Long id, Long issueId);

    long countByIssueId(Long issueId);

    void deleteByIssueId(Long issueId);
}
