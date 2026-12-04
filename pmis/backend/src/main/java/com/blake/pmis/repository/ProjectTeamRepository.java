package com.blake.pmis.repository;

import com.blake.pmis.entity.ProjectTeam;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface ProjectTeamRepository extends JpaRepository<ProjectTeam, Long> {
    List<ProjectTeam> findByProjectId(Long projectId);
    List<ProjectTeam> findByTeamId(Long teamId);
    Optional<ProjectTeam> findByProjectIdAndTeamId(Long projectId, Long teamId);
    Optional<ProjectTeam> findByProjectIdAndPrimaryFlagTrue(Long projectId);
    boolean existsByProjectIdAndTeamId(Long projectId, Long teamId);
    void deleteByProjectId(Long projectId);
    void deleteByProjectIdAndTeamId(Long projectId, Long teamId);
}
