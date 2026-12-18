package com.blake.pmis.repository;

import com.blake.pmis.entity.ChangeLog;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface ChangeLogRepository extends JpaRepository<ChangeLog, Long> {

    List<ChangeLog> findByEntityTypeAndEntityIdOrderByIdDesc(String entityType, Long entityId, Pageable pageable);

    List<ChangeLog> findByEntityTypeAndEntityIdAndIdLessThanOrderByIdDesc(
            String entityType, Long entityId, Long id, Pageable pageable);
}
