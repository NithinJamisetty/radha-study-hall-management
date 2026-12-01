package com.studyhall.repository;

import com.studyhall.model.SeatEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface SeatRepository extends JpaRepository<SeatEntity, Integer> {
    List<SeatEntity> findAllByOrderBySeatNumberAsc();
}
