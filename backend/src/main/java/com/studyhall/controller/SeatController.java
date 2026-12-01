package com.studyhall.controller;

import com.studyhall.service.SeatManagementService;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/seats")
public class SeatController {

    private final SeatManagementService seatService;

    public SeatController(SeatManagementService seatService) {
        this.seatService = seatService;
    }

    @GetMapping
    public ResponseEntity<List<Map<String, Object>>> getAllSeats() {
        List<Map<String, Object>> dtos = seatService.getAllSeats().stream()
                .map(seatService::toDto)
                .toList();
        return ResponseEntity.ok(dtos);
    }

    @PutMapping("/{seatNumber}/assign")
    public ResponseEntity<List<Map<String, Object>>> assignSeat(
            @PathVariable int seatNumber,
            @RequestBody Map<String, Object> occupant
    ) {
        seatService.assignSeat(seatNumber, occupant);
        return getAllSeats();
    }

    @PostMapping("/{seatNumber}/vacate")
    public ResponseEntity<List<Map<String, Object>>> vacateSeat(@PathVariable int seatNumber) {
        seatService.vacateSeat(seatNumber);
        return getAllSeats();
    }

    @PostMapping("/reset")
    public ResponseEntity<List<Map<String, Object>>> resetSeats() {
        List<Map<String, Object>> dtos = seatService.resetDefaultSeats().stream()
                .map(seatService::toDto)
                .toList();
        return ResponseEntity.ok(dtos);
    }
}
