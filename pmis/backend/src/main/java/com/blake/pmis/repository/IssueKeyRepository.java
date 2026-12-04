package com.blake.pmis.repository;

import com.blake.pmis.entity.IssueKey;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface IssueKeyRepository extends JpaRepository<IssueKey, Long> {

    Optional<IssueKey> findByIssueIdAndIsCurrentTrue(Long issueId);

    Optional<IssueKey> findByIdentifierAndNumber(String identifier, Integer number);

    boolean existsByIdentifierAndNumber(String identifier, Integer number);

    List<IssueKey> findByIssueIdOrderByValidFromAsc(Long issueId);
}
