package com.studyhall.controller;

import com.studyhall.service.SeatManagementService;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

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

    @PostMapping("/clear")
    public ResponseEntity<List<Map<String, Object>>> clearAllSeats() {
        List<Map<String, Object>> dtos = seatService.clearAllSeats().stream()
                .map(seatService::toDto)
                .toList();
        return ResponseEntity.ok(dtos);
    }

    @PostMapping("/undo")
    public ResponseEntity<?> undoSeats() {
        try {
            List<Map<String, Object>> dtos = seatService.undoLastChange().stream()
                    .map(seatService::toDto)
                    .toList();
            return ResponseEntity.ok(Map.of("seats", dtos));
        } catch (IllegalStateException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        }
    }

    @PostMapping("/add")
    public ResponseEntity<?> addChairs(@RequestBody Map<String, Object> body) {
        String zone = body.get("zone") != null ? String.valueOf(body.get("zone")) : "BOTH";
        int count = 5;
        if (body.get("count") instanceof Number n) {
            count = n.intValue();
        } else if (body.get("count") != null) {
            try {
                count = Integer.parseInt(String.valueOf(body.get("count")).trim());
            } catch (NumberFormatException ignored) {}
        }
        return ResponseEntity.ok(seatService.addChairs(zone, count));
    }

    @PostMapping("/bulk-import")
    @SuppressWarnings("unchecked")
    public ResponseEntity<?> bulkImportSeats(@RequestBody Map<String, Object> body) {
        Object rawRows = body.get("rows");
        if (!(rawRows instanceof List<?> list)) {
            return ResponseEntity.badRequest().body(Map.of("error", "Missing 'rows' list for bulk import."));
        }
        boolean replaceAll = Boolean.TRUE.equals(body.get("replaceAll"));
        List<Map<String, Object>> rows = (List<Map<String, Object>>) list;
        return ResponseEntity.ok(seatService.bulkImportSeats(rows, replaceAll));
    }

    @PostMapping(value = "/import-excel", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> importExcelSeats(
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "replaceAll", defaultValue = "false") boolean replaceAll
    ) {
        try {
            return ResponseEntity.ok(seatService.importExcelFile(file, replaceAll));
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(Map.of("error", e.getMessage()));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("error", "Failed to read Excel file: " + e.getMessage()));
        }
    }
}
