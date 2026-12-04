package com.blake.pmis.repository;

import com.blake.pmis.entity.Team;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface TeamRepository extends JpaRepository<Team, Long> {
    Optional<Team> findByIdentifier(String identifier);
    boolean existsByIdentifier(String identifier);
    boolean existsByIdentifierIgnoreCase(String identifier);
    boolean existsByIdentifierIgnoreCaseAndIdNot(String identifier, Long id);
    boolean existsByIdAndOwnerId(Long id, Long ownerId);
    List<Team> findByOwnerId(Long ownerId);
}