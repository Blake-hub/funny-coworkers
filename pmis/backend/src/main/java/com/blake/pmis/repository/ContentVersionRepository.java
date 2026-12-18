package com.blake.pmis.repository;

import com.blake.pmis.entity.ContentVersion;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface ContentVersionRepository extends JpaRepository<ContentVersion, Long> {

    Optional<ContentVersion> findFirstByEntityTypeAndEntityIdOrderByIdDesc(String entityType, Long entityId);

    Optional<ContentVersion> findFirstByEntityTypeAndEntityIdAndIdLessThanOrderByIdDesc(
            String entityType, Long entityId, Long id);

    /**
     * Drops every snapshot except the newest {@code keep} ones for the entity.
     * change_log.version_id is set to NULL by the foreign key for pruned rows.
     */
    @Modifying
    @Query(value = "DELETE FROM content_version "
            + "WHERE entity_type = :entityType AND entity_id = :entityId "
            + "AND id NOT IN (SELECT id FROM content_version "
            + "WHERE entity_type = :entityType AND entity_id = :entityId "
            + "ORDER BY id DESC LIMIT :keep)", nativeQuery = true)
    int deleteOlderThan(@Param("entityType") String entityType,
                        @Param("entityId") Long entityId,
                        @Param("keep") int keep);
}
