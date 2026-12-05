package com.studyhall.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.studyhall.model.SeatEntity;
import com.studyhall.repository.SeatRepository;
import jakarta.annotation.PostConstruct;
import org.apache.poi.ss.usermodel.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.util.*;

@Service
public class SeatManagementService {

    private static final String[] MALE_FIRST = {
            "Aarav", "Vivaan", "Aditya", "Vihaan", "Arjun", "Sai", "Reyansh", "Ayaan", "Krishna", "Ishaan",
            "Shaurya", "Atharv", "Rohan", "Karthik", "Nikhil", "Siddharth", "Pranav", "Harsha", "Varun", "Tejas",
            "Manish", "Deepak", "Vikram", "Rahul", "Suresh", "Mahesh", "Kiran", "Naveen", "Tarun", "Abhishek",
            "Pavan", "Gaurav", "Akhil", "Yash", "Dev", "Kunal", "Ashwin", "Nithin", "Sandeep", "Chaitanya",
            "Lokesh", "Dinesh", "Rajesh", "Vishnu", "Bharath"
    };

    private static final String[] FEMALE_FIRST = {
            "Ananya", "Diya", "Saanvi", "Aadhya", "Pari", "Myra", "Ira", "Kavya", "Neha", "Pooja",
            "Sneha", "Priya", "Divya", "Keerthi", "Swathi", "Meghana", "Harini", "Roshni", "Shruti", "Nandini",
            "Lakshmi", "Padma", "Aishwarya", "Bhavana", "Deepika", "Gayathri", "Jahnavi", "Lavanya", "Mounika", "Nikita",
            "Pavani", "Ramya", "Sahithi", "Sravani", "Tejaswini"
    };

    private static final String[] LAST_NAMES = {
            "Sharma", "Reddy", "Verma", "Patel", "Nair", "Rao", "Gupta", "Iyer", "Singh", "Kulkarni",
            "Joshi", "Mehta", "Naidu", "Choudhary", "Desai", "Agarwal", "Bhat", "Prasad", "Kumar", "Menon"
    };

    private static final String[] EXAMS = {
            "UPSC CSE", "SSC CGL", "NEET PG", "CA Final", "GATE CS", "Bank PO", "State PSC", "CAT / MBA", "JEE Adv", "CLAT"
    };

    private static final String[] SHIFTS = {"Full Day", "Morning", "Afternoon", "Evening"};

    private static final Set<Integer> EMPTY_SEATS = Set.of(
            5, 12, 18, 24, 31, 37, 43, 48, 51, 53, 55,
            59, 64, 69, 73, 78, 82, 87, 91, 95, 98, 100
    );

    private final SeatRepository seatRepository;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private volatile List<SeatEntity> lastUndoSnapshot = null;

    public SeatManagementService(SeatRepository seatRepository) {
        this.seatRepository = seatRepository;
    }

    @PostConstruct
    public void ensureSeeded() {
        if (seatRepository.count() == 0) {
            seed100Seats();
        }
    }

    @Transactional
    public synchronized List<SeatEntity> getAllSeats() {
        if (seatRepository.count() == 0) {
            seed100Seats();
        }
        return seatRepository.findAllByOrderBySeatNumberAsc();
    }

    @Transactional
    public synchronized SeatEntity assignSeat(int seatNumber, Map<String, Object> occupant) {
        captureUndoSnapshot();
        SeatEntity seat = seatRepository.findById(seatNumber)
                .orElseThrow(() -> new IllegalArgumentException("Seat not found: " + seatNumber));
        applyOccupantToSeat(seat, occupant);
        return seatRepository.save(seat);
    }

    @Transactional
    public synchronized SeatEntity vacateSeat(int seatNumber) {
        captureUndoSnapshot();
        SeatEntity seat = seatRepository.findById(seatNumber)
                .orElseThrow(() -> new IllegalArgumentException("Seat not found: " + seatNumber));
        clearSeatOccupant(seat);
        return seatRepository.save(seat);
    }

    @Transactional
    public synchronized List<SeatEntity> undoLastChange() {
        if (lastUndoSnapshot == null || lastUndoSnapshot.isEmpty()) {
            throw new IllegalStateException("No previous seat state available to undo.");
        }
        List<SeatEntity> restore = cloneSeatList(lastUndoSnapshot);
        lastUndoSnapshot = cloneSeatList(getAllSeats());
        seatRepository.saveAll(restore);
        return seatRepository.findAllByOrderBySeatNumberAsc();
    }

    private void captureUndoSnapshot() {
        lastUndoSnapshot = cloneSeatList(getAllSeats());
    }

    private List<SeatEntity> cloneSeatList(List<SeatEntity> source) {
        List<SeatEntity> copy = new ArrayList<>(source.size());
        for (SeatEntity s : source) {
            SeatEntity c = new SeatEntity();
            c.setSeatNumber(s.getSeatNumber());
            c.setSeatCode(s.getSeatCode());
            c.setZone(s.getZone());
            c.setHall(s.getHall());
            c.setRowLabel(s.getRowLabel());
            c.setColIndex(s.getColIndex());
            c.setAcZone(s.isAcZone());
            c.setHasPowerSocket(s.isHasPowerSocket());
            c.setStatus(s.getStatus());
            c.setOccupantName(s.getOccupantName());
            c.setGender(s.getGender());
            c.setPhone(s.getPhone());
            c.setShift(s.getShift());
            c.setMonthlyFee(s.getMonthlyFee());
            c.setFeeStatus(s.getFeeStatus());
            c.setLockerNumber(s.getLockerNumber());
            c.setAdmissionDate(s.getAdmissionDate());
            c.setValidUntil(s.getValidUntil());
            c.setExamTarget(s.getExamTarget());
            c.setNotes(s.getNotes());
            c.setSecondaryOccupantJson(s.getSecondaryOccupantJson());
            copy.add(c);
        }
        return copy;
    }

    @Transactional
    public synchronized Map<String, Object> importExcelFile(MultipartFile file, boolean replaceAll) throws Exception {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Uploaded file is empty.");
        }
        String filename = file.getOriginalFilename() != null ? file.getOriginalFilename().toLowerCase(Locale.ROOT) : "";
        List<Map<String, Object>> parsedRows;
        if (filename.endsWith(".csv") || filename.endsWith(".tsv") || filename.endsWith(".txt")) {
            parsedRows = parseDelimitedRows(file);
        } else {
            parsedRows = parseSpreadsheetRows(file);
        }
        return bulkImportSeats(parsedRows, replaceAll);
    }

    @Transactional
    public synchronized Map<String, Object> bulkImportSeats(List<Map<String, Object>> rows, boolean replaceAll) {
        captureUndoSnapshot();
        List<SeatEntity> allSeats = getAllSeats();
        Map<Integer, SeatEntity> byNumber = new LinkedHashMap<>();
        Map<String, SeatEntity> byCode = new HashMap<>();
        Map<Integer, String> initialStatus = new HashMap<>();

        for (SeatEntity s : allSeats) {
            byNumber.put(s.getSeatNumber(), s);
            byCode.put(normalizeCode(s.getSeatCode()), s);
            initialStatus.put(s.getSeatNumber(), s.getStatus());
        }

        if (replaceAll) {
            for (SeatEntity s : allSeats) {
                clearSeatOccupant(s);
            }
        }

        Set<Integer> touchedSeats = new HashSet<>();
        List<Map<String, Object>> autoAssignRows = new ArrayList<>();
        List<String> errors = new ArrayList<>();
        int updatedCount = 0;
        int explicitVacatedCount = 0;
        int skippedCount = 0;

        if (rows != null) {
            for (int i = 0; i < rows.size(); i++) {
                Map<String, Object> row = rows.get(i);
                if (row == null) continue;

                SeatEntity target = resolveTargetSeat(row, byNumber, byCode);
                if (target != null) {
                    touchedSeats.add(target.getSeatNumber());
                    if (isVacateRow(row)) {
                        clearSeatOccupant(target);
                        explicitVacatedCount++;
                    } else {
                        applyOccupantToSeat(target, row);
                        updatedCount++;
                    }
                } else if (hasSeatReference(row)) {
                    skippedCount++;
                    errors.add("Row " + (i + 1) + ": unknown seat reference '" + str(row.get("seatCode"), str(row.get("seatNumber"), "?")) + "'");
                } else if (!isVacateRow(row) && !str(row.get("name"), "").isEmpty()) {
                    autoAssignRows.add(row);
                } else {
                    skippedCount++;
                }
            }
        }

        for (Map<String, Object> row : autoAssignRows) {
            String zone = normalizeZone(str(row.get("zone"), str(row.get("hall"), "")));
            SeatEntity available = findNextAvailableSeat(allSeats, touchedSeats, zone);
            if (available == null) {
                skippedCount++;
                errors.add("No empty seat left" + (!zone.isEmpty() ? " in " + zone + " zone" : "") + " for " + str(row.get("name"), "student"));
                continue;
            }
            touchedSeats.add(available.getSeatNumber());
            applyOccupantToSeat(available, row);
            updatedCount++;
        }

        seatRepository.saveAll(allSeats);

        int vacatedCount = explicitVacatedCount;
        if (replaceAll) {
            for (SeatEntity s : allSeats) {
                if ("OCCUPIED".equals(initialStatus.get(s.getSeatNumber())) && "EMPTY".equals(s.getStatus())) {
                    vacatedCount++;
                }
            }
        }

        List<Map<String, Object>> dtos = seatRepository.findAllByOrderBySeatNumberAsc().stream()
                .map(this::toDto)
                .toList();

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("seats", dtos);
        result.put("updatedCount", updatedCount);
        result.put("vacatedCount", vacatedCount);
        result.put("skippedCount", skippedCount);
        result.put("errors", errors);
        return result;
    }

    private void applyOccupantToSeat(SeatEntity seat, Map<String, Object> occupant) {
        seat.setStatus("OCCUPIED");
        seat.setOccupantName(str(occupant.get("name"), "Student"));
        seat.setGender(normalizeGender(str(occupant.get("gender"), "male")));
        seat.setPhone(formatPhone(occupant.get("phone")));
        seat.setShift(normalizeShift(str(occupant.get("shift"), "Full Day")));

        int defaultFee = seat.isAcZone()
                ? ("Full Day".equals(seat.getShift()) ? 2200 : 1400)
                : ("Full Day".equals(seat.getShift()) ? 1500 : 950);
        int fee = parseFee(occupant.get("monthlyFee"), defaultFee);
        seat.setMonthlyFee(fee);
        seat.setFeeStatus(normalizeFeeStatus(str(occupant.get("feeStatus"), "PAID")));
        seat.setLockerNumber(blankToNull(str(occupant.get("lockerNumber"), "")));
        seat.setAdmissionDate(str(occupant.get("admissionDate"), LocalDate.now().toString()));
        seat.setValidUntil(str(occupant.get("validUntil"), LocalDate.now().plusDays(30).toString()));
        seat.setExamTarget(str(occupant.get("examTarget"), "Competitive Exams"));
        seat.setNotes(blankToNull(str(occupant.get("notes"), "")));
        if (occupant.containsKey("secondaryOccupant")) {
            Object secObj = occupant.get("secondaryOccupant");
            if (secObj == null) {
                seat.setSecondaryOccupantJson(null);
            } else {
                try {
                    seat.setSecondaryOccupantJson(objectMapper.writeValueAsString(secObj));
                } catch (Exception ignored) {
                    // keep existing secondary occupant on serialization edge case
                }
            }
        }
    }

    private void clearSeatOccupant(SeatEntity seat) {
        seat.setStatus("EMPTY");
        seat.setOccupantName(null);
        seat.setGender(null);
        seat.setPhone(null);
        seat.setShift(null);
        seat.setMonthlyFee(null);
        seat.setFeeStatus(null);
        seat.setLockerNumber(null);
        seat.setAdmissionDate(null);
        seat.setValidUntil(null);
        seat.setExamTarget(null);
        seat.setNotes(null);
        seat.setSecondaryOccupantJson(null);
    }

    private List<Map<String, Object>> parseSpreadsheetRows(MultipartFile file) throws Exception {
        DataFormatter formatter = new DataFormatter(Locale.ENGLISH);
        try (Workbook wb = WorkbookFactory.create(file.getInputStream())) {
            Sheet targetSheet = wb.getSheetAt(0);
            for (int i = 0; i < wb.getNumberOfSheets(); i++) {
                String sName = wb.getSheetName(i).toLowerCase(Locale.ROOT);
                if (sName.contains("seat") || sName.contains("student") || sName.contains("roster") || sName.contains("hall")) {
                    targetSheet = wb.getSheetAt(i);
                    break;
                }
            }
            FormulaEvaluator evaluator = wb.getCreationHelper().createFormulaEvaluator();
            List<List<String>> table = new ArrayList<>();
            for (Row row : targetSheet) {
                int lastCol = Math.max(row.getLastCellNum(), 0);
                List<String> cells = new ArrayList<>(lastCol);
                boolean anyNonEmpty = false;
                for (int c = 0; c < lastCol; c++) {
                    Cell cell = row.getCell(c, Row.MissingCellPolicy.RETURN_BLANK_AS_NULL);
                    String val = "";
                    if (cell != null) {
                        if (cell.getCellType() == CellType.NUMERIC && DateUtil.isCellDateFormatted(cell)) {
                            val = cell.getLocalDateTimeCellValue().toLocalDate().toString();
                        } else {
                            val = formatter.formatCellValue(cell, evaluator).trim();
                        }
                    }
                    if (!val.isEmpty()) anyNonEmpty = true;
                    cells.add(val);
                }
                if (anyNonEmpty) table.add(cells);
            }
            return mapTableRows(table);
        }
    }

    private List<Map<String, Object>> parseDelimitedRows(MultipartFile file) throws Exception {
        List<List<String>> table = new ArrayList<>();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            Character delimiter = null;
            while ((line = reader.readLine()) != null) {
                if (line.isBlank()) continue;
                if (line.startsWith("\uFEFF")) line = line.substring(1);
                if (delimiter == null) {
                    delimiter = line.contains("\t") ? '\t' : ',';
                }
                table.add(splitCsvLine(line, delimiter));
            }
        }
        return mapTableRows(table);
    }

    private List<String> splitCsvLine(String line, char delimiter) {
        List<String> out = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean inQuotes = false;
        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (ch == '"') {
                if (inQuotes && i + 1 < line.length() && line.charAt(i + 1) == '"') {
                    cur.append('"');
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (ch == delimiter && !inQuotes) {
                out.add(cur.toString().trim());
                cur.setLength(0);
            } else {
                cur.append(ch);
            }
        }
        out.add(cur.toString().trim());
        return out;
    }

    private List<Map<String, Object>> mapTableRows(List<List<String>> table) {
        if (table.isEmpty()) return List.of();
        int headerIdx = 0;
        Map<Integer, String> colMap = Map.of();
        for (int r = 0; r < Math.min(table.size(), 6); r++) {
            Map<Integer, String> candidate = detectHeaders(table.get(r));
            if (candidate.containsValue("name") || candidate.containsValue("seatCode") || candidate.containsValue("seatNumber")) {
                headerIdx = r;
                colMap = candidate;
                break;
            }
        }
        if (colMap.isEmpty()) {
            colMap = detectHeaders(table.get(0));
        }

        List<Map<String, Object>> rows = new ArrayList<>();
        for (int r = headerIdx + 1; r < table.size(); r++) {
            List<String> cells = table.get(r);
            Map<String, Object> mapped = new LinkedHashMap<>();
            boolean hasData = false;
            for (Map.Entry<Integer, String> entry : colMap.entrySet()) {
                int idx = entry.getKey();
                if (idx < cells.size()) {
                    String val = cells.get(idx).trim();
                    if (!val.isEmpty()) {
                        mapped.put(entry.getValue(), val);
                        hasData = true;
                    }
                }
            }
            if (hasData) {
                rows.add(mapped);
            }
        }
        return rows;
    }

    private Map<Integer, String> detectHeaders(List<String> headers) {
        Map<Integer, String> map = new LinkedHashMap<>();
        for (int i = 0; i < headers.size(); i++) {
            String norm = headers.get(i).toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
            if (norm.isEmpty()) continue;
            if (norm.contains("seatcode") || norm.equals("code") || norm.equals("chair")) map.put(i, "seatCode");
            else if (norm.contains("seatno") || norm.contains("seatnum") || norm.equals("seat") || norm.equals("desk") || norm.equals("slot")) map.put(i, "seatNumber");
            else if (norm.contains("zone") || norm.contains("hall") || norm.contains("acnonac") || norm.equals("ac")) map.put(i, "zone");
            else if (norm.equals("name") || norm.contains("studentname") || norm.contains("fullname") || norm.contains("occupant")) map.put(i, "name");
            else if (norm.contains("gender") || norm.equals("sex") || norm.equals("mf")) map.put(i, "gender");
            else if (norm.contains("phone") || norm.contains("mobile") || norm.contains("contact") || norm.contains("whatsapp")) map.put(i, "phone");
            else if (norm.contains("shift") || norm.contains("timing") || norm.contains("batch")) map.put(i, "shift");
            else if (norm.contains("feestatus") || norm.contains("paymentstatus") || norm.equals("paid") || norm.equals("due")) map.put(i, "feeStatus");
            else if (norm.equals("status") || norm.contains("seatstatus")) map.put(i, "status");
            else if (norm.contains("fee") || norm.contains("amount") || norm.contains("rent") || norm.contains("charges")) map.put(i, "monthlyFee");
            else if (norm.contains("locker")) map.put(i, "lockerNumber");
            else if (norm.contains("admission") || norm.contains("joined") || norm.contains("startdate") || norm.contains("joining")) map.put(i, "admissionDate");
            else if (norm.contains("valid") || norm.contains("expiry") || norm.contains("duedate") || norm.contains("renewal")) map.put(i, "validUntil");
            else if (norm.contains("exam") || norm.contains("target") || norm.contains("course") || norm.contains("prep")) map.put(i, "examTarget");
            else if (norm.contains("note") || norm.contains("remark") || norm.contains("comment")) map.put(i, "notes");
        }
        return map;
    }

    private SeatEntity resolveTargetSeat(Map<String, Object> row, Map<Integer, SeatEntity> byNumber, Map<String, SeatEntity> byCode) {
        String rawCode = str(row.get("seatCode"), "");
        String rawNum = str(row.get("seatNumber"), "");
        String zone = normalizeZone(str(row.get("zone"), ""));

        String combined = !rawCode.isEmpty() ? rawCode : rawNum;
        if (combined.isEmpty()) return null;

        String upper = normalizeCode(combined);
        if (byCode.containsKey(upper)) return byCode.get(upper);

        // Handle "AC1", "NA5", "NONAC-10"
        if (upper.startsWith("AC")) {
            Integer n = parsePositiveInt(upper.substring(2));
            if (n != null && n >= 1 && n <= 55) return byNumber.get(n);
        }
        if (upper.startsWith("NA") || upper.startsWith("NONAC")) {
            Integer n = parsePositiveInt(upper.replaceFirst("^(NONAC|NA)", ""));
            if (n != null && n >= 1 && n <= 45) return byNumber.get(55 + n);
        }

        Integer num = parsePositiveInt(combined);
        if (num != null) {
            if ("NON_AC".equals(zone) && num >= 1 && num <= 45) {
                // If user provided zone=Non-AC and seatNumber=1..45 or 56..100:
                return byNumber.get(55 + num);
            }
            return byNumber.get(num);
        }
        return null;
    }

    private boolean hasSeatReference(Map<String, Object> row) {
        return !str(row.get("seatCode"), "").isEmpty() || !str(row.get("seatNumber"), "").isEmpty();
    }

    private boolean isVacateRow(Map<String, Object> row) {
        String status = str(row.get("status"), "").toUpperCase(Locale.ROOT);
        String name = str(row.get("name"), "").toLowerCase(Locale.ROOT);
        Object vacateFlag = row.get("vacate");
        if (vacateFlag instanceof Boolean b && b) return true;
        if ("EMPTY".equals(status) || "VACANT".equals(status) || "AVAILABLE".equals(status)) return true;
        return Set.of("empty", "vacant", "available", "none", "free").contains(name);
    }

    private SeatEntity findNextAvailableSeat(List<SeatEntity> allSeats, Set<Integer> touchedSeats, String zone) {
        for (SeatEntity s : allSeats) {
            if (touchedSeats.contains(s.getSeatNumber())) continue;
            if (!zone.isEmpty() && !zone.equals(s.getZone())) continue;
            if ("EMPTY".equals(s.getStatus())) return s;
        }
        return null;
    }

    private String normalizeCode(String code) {
        return code.toUpperCase(Locale.ROOT).replaceAll("[\\s_]+", "").replace("-", "");
    }

    private Integer parsePositiveInt(String s) {
        if (s == null) return null;
        String digits = s.replaceAll("[^0-9]", "");
        if (digits.isEmpty()) return null;
        try {
            return Integer.parseInt(digits);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private String normalizeZone(String raw) {
        String lower = raw.toLowerCase(Locale.ROOT).trim();
        if (lower.isEmpty()) return "";
        if (lower.contains("non") || lower.startsWith("na") || lower.equals("no")) return "NON_AC";
        if (lower.contains("ac") || lower.equals("yes")) return "AC";
        return "";
    }

    private String normalizeGender(String raw) {
        String lower = raw.toLowerCase(Locale.ROOT).trim();
        if (lower.startsWith("f") || lower.contains("girl") || lower.contains("woman") || lower.contains("lady")) {
            return "female";
        }
        return "male";
    }

    private String normalizeShift(String raw) {
        String lower = raw.toLowerCase(Locale.ROOT).trim();
        if (lower.contains("morn")) return "Morning";
        if (lower.contains("after") || lower.contains("noon")) return "Afternoon";
        if (lower.contains("even") || lower.contains("night")) return "Evening";
        return "Full Day";
    }

    private String normalizeFeeStatus(String raw) {
        String lower = raw.toLowerCase(Locale.ROOT).trim();
        if (lower.contains("pend") || lower.contains("due") || lower.contains("unpaid") || lower.equals("no")) {
            return "PENDING";
        }
        return "PAID";
    }

    private String formatPhone(Object raw) {
        String s = str(raw, "+91 9800000000");
        if (s.endsWith(".0")) s = s.substring(0, s.length() - 2);
        return s;
    }

    private int parseFee(Object raw, int fallback) {
        if (raw instanceof Number n) return n.intValue();
        String s = str(raw, "").replaceAll("[^0-9.]", "");
        if (s.isEmpty()) return fallback;
        try {
            return (int) Math.round(Double.parseDouble(s));
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    @Transactional
    public List<SeatEntity> resetDefaultSeats() {
        seatRepository.deleteAll();
        seed100Seats();
        return seatRepository.findAllByOrderBySeatNumberAsc();
    }

    private void seed100Seats() {
        String[] acRows = {"A", "B", "C", "D", "E", "F"};
        String[] nonAcRows = {"G", "H", "J", "K", "L"};
        int maleCounter = 0;
        int femaleCounter = 0;
        List<SeatEntity> batch = new ArrayList<>(100);

        for (int i = 0; i < 100; i++) {
            int seatNumber = i + 1;
            boolean isAc = seatNumber <= 55;
            SeatEntity s = new SeatEntity();
            s.setSeatNumber(seatNumber);
            s.setAcZone(isAc);
            s.setZone(isAc ? "AC" : "NON_AC");
            s.setHall(isAc ? "AC Zone (55 Seats)" : "Non-AC Zone (45 Seats)");

            int colIndex;
            if (isAc) {
                int idx = seatNumber - 1;
                s.setRowLabel(acRows[idx / 10]);
                colIndex = (idx % 10) + 1;
                s.setSeatCode(String.format("AC-%02d", seatNumber));
            } else {
                int idx = seatNumber - 56;
                s.setRowLabel(nonAcRows[idx / 10]);
                colIndex = (idx % 10) + 1;
                s.setSeatCode(String.format("NA-%02d", idx + 1));
            }
            s.setColIndex(colIndex);
            s.setHasPowerSocket(isAc || colIndex <= 3 || colIndex >= 8);

            if (EMPTY_SEATS.contains(seatNumber)) {
                s.setStatus("EMPTY");
                batch.add(s);
                continue;
            }

            boolean isFemale = (seatNumber * 5 + colIndex * 3) % 11 < 5;
            String gender = isFemale ? "female" : "male";
            String name;
            if (isFemale) {
                String fn = FEMALE_FIRST[femaleCounter % FEMALE_FIRST.length];
                String ln = LAST_NAMES[(femaleCounter * 2 + colIndex + 1) % LAST_NAMES.length];
                name = fn + " " + ln;
                femaleCounter++;
            } else {
                String fn = MALE_FIRST[maleCounter % MALE_FIRST.length];
                String ln = LAST_NAMES[(maleCounter * 3 + colIndex) % LAST_NAMES.length];
                name = fn + " " + ln;
                maleCounter++;
            }

            String shift = SHIFTS[(seatNumber + colIndex) % SHIFTS.length];
            boolean pendingFee = seatNumber % 8 == 0;
            int fee = !isAc
                    ? ("Full Day".equals(shift) ? 1500 : 950)
                    : ("Full Day".equals(shift) ? 2200 : 1400);

            String admDate = LocalDate.now().minusDays(20L + ((seatNumber * 3L) % 120L)).toString();
            String validUntil = pendingFee
                    ? LocalDate.now().minusDays(2).toString()
                    : LocalDate.now().plusDays(15L + (seatNumber % 14)).toString();

            s.setStatus("OCCUPIED");
            s.setOccupantName(name);
            s.setGender(gender);
            s.setPhone(String.format("+91 98700%05d", 4120 + seatNumber * 9));
            s.setShift(shift);
            s.setMonthlyFee(fee);
            s.setFeeStatus(pendingFee ? "PENDING" : "PAID");
            s.setLockerNumber(seatNumber % 3 == 0 ? String.format("L-%03d", seatNumber) : null);
            s.setAdmissionDate(admDate);
            s.setValidUntil(validUntil);
            s.setExamTarget(EXAMS[(seatNumber + colIndex) % EXAMS.length]);
            s.setNotes(pendingFee ? "Fee renewal reminder sent" : null);
            batch.add(s);
        }

        seatRepository.saveAll(batch);
    }

    public Map<String, Object> toDto(SeatEntity s) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seatNumber", s.getSeatNumber());
        map.put("seatCode", s.getSeatCode());
        map.put("zone", s.getZone());
        map.put("hall", s.getHall());
        map.put("rowLabel", s.getRowLabel());
        map.put("colIndex", s.getColIndex());
        map.put("isAcZone", s.isAcZone());
        map.put("hasPowerSocket", s.isHasPowerSocket());
        map.put("status", s.getStatus());

        if ("OCCUPIED".equals(s.getStatus())) {
            Map<String, Object> occ = new LinkedHashMap<>();
            occ.put("name", s.getOccupantName());
            occ.put("gender", s.getGender());
            occ.put("phone", s.getPhone());
            occ.put("shift", s.getShift());
            occ.put("monthlyFee", s.getMonthlyFee());
            occ.put("feeStatus", s.getFeeStatus());
            if (s.getLockerNumber() != null) occ.put("lockerNumber", s.getLockerNumber());
            occ.put("admissionDate", s.getAdmissionDate());
            occ.put("validUntil", s.getValidUntil());
            occ.put("examTarget", s.getExamTarget());
            if (s.getNotes() != null) occ.put("notes", s.getNotes());
            map.put("occupant", occ);
            if (s.getSecondaryOccupantJson() != null && !s.getSecondaryOccupantJson().isBlank()) {
                try {
                    Map<String, Object> sec = objectMapper.readValue(
                            s.getSecondaryOccupantJson(),
                            new TypeReference<Map<String, Object>>() {}
                    );
                    map.put("secondaryOccupant", sec);
                } catch (Exception ignored) {
                    // ignore malformed JSON
                }
            }
        }
        return map;
    }

    private String str(Object val, String fallback) {
        if (val == null) return fallback;
        String s = String.valueOf(val).trim();
        return s.isEmpty() ? fallback : s;
    }

    private String blankToNull(String val) {
        return (val == null || val.isBlank()) ? null : val;
    }
}
