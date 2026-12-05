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

    private static final String[] AC_ROW_LABELS = {
            "A", "B", "C", "D", "E", "F", "G", "H", "J", "K", "L", "M", "N", "P", "Q", "R", "S", "T"
    };
    private static final String[] NON_AC_ROW_LABELS = {
            "G", "H", "J", "K", "L", "M", "N", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z"
    };
    private static final Set<String> MONTH_HEADERS = Set.of(
            "january", "february", "march", "april", "may", "june",
            "july", "august", "september", "october", "november", "december",
            "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"
    );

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
        int acAddedCount = 0;
        int nonAcAddedCount = 0;

        if (rows != null) {
            for (int i = 0; i < rows.size(); i++) {
                Map<String, Object> row = rows.get(i);
                if (row == null) continue;

                SeatEntity target = resolveTargetSeat(row, byNumber, byCode);
                if (target == null && hasSeatReference(row) && !isVacateRow(row)) {
                    int[] req = parseRequestedZoneAndIndex(row);
                    if (req != null) {
                        String reqZone = req[0] == 0 ? "AC" : "NON_AC";
                        int reqIndex = req[1];
                        int curZoneCount = (int) allSeats.stream().filter(s -> reqZone.equals(s.getZone())).count();
                        if (reqIndex > curZoneCount) {
                            int toAdd = reqIndex - curZoneCount;
                            appendZoneChairs(allSeats, reqZone, toAdd);
                            rebuildSeatIndexes(allSeats, byNumber, byCode);
                            if ("AC".equals(reqZone)) acAddedCount += toAdd;
                            else nonAcAddedCount += toAdd;
                            target = resolveTargetSeat(row, byNumber, byCode);
                        }
                    }
                }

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
                String expandZone = zone.isEmpty() ? "NON_AC" : zone;
                List<SeatEntity> added = appendZoneChairs(allSeats, expandZone, 1);
                rebuildSeatIndexes(allSeats, byNumber, byCode);
                if ("AC".equals(expandZone)) acAddedCount += 1;
                else nonAcAddedCount += 1;
                available = added.get(0);
            }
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
        result.put("addedChairsCount", acAddedCount + nonAcAddedCount);
        result.put("acAddedCount", acAddedCount);
        result.put("nonAcAddedCount", nonAcAddedCount);
        result.put("errors", errors);
        return result;
    }

    @Transactional
    public synchronized Map<String, Object> addChairs(String rawZone, int rawCount) {
        captureUndoSnapshot();
        int count = Math.max(1, Math.min(200, rawCount));
        String zone = rawZone == null ? "BOTH" : rawZone.trim().toUpperCase(Locale.ROOT);
        List<SeatEntity> allSeats = getAllSeats();
        int addedAc = 0;
        int addedNonAc = 0;

        if ("BOTH".equals(zone)) {
            addedAc = (int) Math.ceil(count / 2.0);
            addedNonAc = count / 2;
            if (addedAc > 0) appendZoneChairs(allSeats, "AC", addedAc);
            if (addedNonAc > 0) appendZoneChairs(allSeats, "NON_AC", addedNonAc);
        } else if ("AC".equals(zone)) {
            addedAc = count;
            appendZoneChairs(allSeats, "AC", addedAc);
        } else {
            addedNonAc = count;
            appendZoneChairs(allSeats, "NON_AC", addedNonAc);
        }

        seatRepository.saveAll(allSeats);
        List<Map<String, Object>> dtos = seatRepository.findAllByOrderBySeatNumberAsc().stream()
                .map(this::toDto)
                .toList();
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("seats", dtos);
        res.put("addedAc", addedAc);
        res.put("addedNonAc", addedNonAc);
        return res;
    }

    private List<SeatEntity> appendZoneChairs(List<SeatEntity> allSeats, String zone, int count) {
        boolean isAc = "AC".equals(zone);
        int existingZoneCount = (int) allSeats.stream().filter(s -> zone.equals(s.getZone())).count();
        int nextTotal = existingZoneCount + count;
        String hallLabel = isAc ? "AC Zone (" + nextTotal + " Seats)" : "Non-AC Zone (" + nextTotal + " Seats)";
        int maxSeatNum = allSeats.stream().mapToInt(SeatEntity::getSeatNumber).max().orElse(0);

        for (SeatEntity s : allSeats) {
            if (zone.equals(s.getZone())) {
                s.setHall(hallLabel);
            }
        }

        String[] rowLabels = isAc ? AC_ROW_LABELS : NON_AC_ROW_LABELS;
        List<SeatEntity> created = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            int idx = existingZoneCount + i;
            int seatNum = ++maxSeatNum;
            int rowIdx = idx / 10;
            String rowLabel = rowIdx < rowLabels.length ? rowLabels[rowIdx] : (isAc ? "AR" : "NR") + (rowIdx + 1);
            int colIndex = (idx % 10) + 1;
            String seatCode = String.format("%s-%02d", isAc ? "AC" : "NA", idx + 1);

            SeatEntity s = new SeatEntity();
            s.setSeatNumber(seatNum);
            s.setSeatCode(seatCode);
            s.setZone(zone);
            s.setHall(hallLabel);
            s.setRowLabel(rowLabel);
            s.setColIndex(colIndex);
            s.setAcZone(isAc);
            s.setHasPowerSocket(isAc || colIndex <= 3 || colIndex >= 8);
            s.setStatus("EMPTY");
            allSeats.add(s);
            created.add(s);
        }
        return created;
    }

    private void rebuildSeatIndexes(List<SeatEntity> allSeats, Map<Integer, SeatEntity> byNumber, Map<String, SeatEntity> byCode) {
        byNumber.clear();
        byCode.clear();
        for (SeatEntity s : allSeats) {
            byNumber.put(s.getSeatNumber(), s);
            byCode.put(normalizeCode(s.getSeatCode()), s);
        }
    }

    private void applyOccupantToSeat(SeatEntity seat, Map<String, Object> occupant) {
        String rawName = str(occupant.get("name"), "Student");
        String cleanedName = rawName.replaceFirst("(?i)^(?:(?:mr|mrs|ms|miss|dr|prof|sri|smt|shri|kumari|mx)\\.?\\s+)+", "")
                .replaceAll("\\s+", " ")
                .trim();
        if (cleanedName.isEmpty()) cleanedName = rawName;
        seat.setStatus("OCCUPIED");
        seat.setOccupantName(cleanedName);
        String rawGender = str(occupant.get("gender"), "");
        if (rawGender.isEmpty() && rawName.toLowerCase(Locale.ROOT).matches("^(?:mrs|ms|miss|smt|kumari)\\.?\\s+.*")) {
            rawGender = "female";
        }
        seat.setGender(normalizeGender(rawGender.isEmpty() ? "male" : rawGender));
        seat.setPhone(formatPhone(occupant.get("phone")));
        seat.setShift(normalizeShift(str(occupant.get("shift"), "Full Day")));

        int defaultFee = seat.isAcZone()
                ? ("Full Day".equals(seat.getShift()) ? 2200 : 1400)
                : ("Full Day".equals(seat.getShift()) ? 1500 : 950);
        int fee = parseFee(occupant.get("monthlyFee"), defaultFee);
        seat.setMonthlyFee(fee);
        seat.setFeeStatus(normalizeFeeStatus(str(occupant.get("feeStatus"), "PAID")));
        String locker = blankToNull(str(occupant.get("lockerNumber"), ""));
        if (locker != null && locker.endsWith(".0")) {
            locker = locker.substring(0, locker.length() - 2);
        }
        seat.setLockerNumber(locker);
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
        String content;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(file.getInputStream(), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                if (sb.length() > 0) sb.append('\n');
                sb.append(line);
            }
            content = sb.toString();
        }
        if (content.startsWith("\uFEFF")) content = content.substring(1);
        char delimiter = detectDelimiter(content);
        List<List<String>> table = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder cur = new StringBuilder();
        boolean inQuotes = false;

        for (int i = 0; i < content.length(); i++) {
            char ch = content.charAt(i);
            if (ch == '"') {
                if (inQuotes && i + 1 < content.length() && content.charAt(i + 1) == '"') {
                    cur.append('"');
                    i++;
                } else {
                    inQuotes = !inQuotes;
                }
            } else if (ch == delimiter && !inQuotes) {
                row.add(cur.toString().trim());
                cur.setLength(0);
            } else if ((ch == '\n' || ch == '\r') && !inQuotes) {
                if (ch == '\r' && i + 1 < content.length() && content.charAt(i + 1) == '\n') i++;
                row.add(cur.toString().trim());
                if (row.stream().anyMatch(c -> !c.isEmpty())) table.add(row);
                row = new ArrayList<>();
                cur.setLength(0);
            } else if ((ch == '\n' || ch == '\r') && inQuotes) {
                if (ch == '\r' && i + 1 < content.length() && content.charAt(i + 1) == '\n') i++;
                cur.append(' ');
            } else {
                cur.append(ch);
            }
        }
        row.add(cur.toString().trim());
        if (row.stream().anyMatch(c -> !c.isEmpty())) table.add(row);
        return mapTableRows(table);
    }

    private char detectDelimiter(String content) {
        boolean inQuotes = false;
        int tabs = 0, semis = 0, commas = 0;
        for (int i = 0; i < content.length(); i++) {
            char ch = content.charAt(i);
            if (ch == '"') {
                inQuotes = !inQuotes;
            } else if (!inQuotes) {
                if (ch == '\n' || ch == '\r') {
                    if (tabs + semis + commas > 0) break;
                } else if (ch == '\t') tabs++;
                else if (ch == ';') semis++;
                else if (ch == ',') commas++;
            }
        }
        if (tabs > 0 && tabs >= commas) return '\t';
        if (semis > 0 && commas == 0) return ';';
        return ',';
    }

    private List<Map<String, Object>> mapTableRows(List<List<String>> table) {
        if (table.isEmpty()) return List.of();
        int headerIdx = 0;
        Map<Integer, String> colMap = Map.of();
        for (int r = 0; r < Math.min(table.size(), 15); r++) {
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

        List<Integer> monthFeeCols = new ArrayList<>();
        List<String> headerRow = table.get(headerIdx);
        for (int i = 0; i < headerRow.size(); i++) {
            String norm = headerRow.get(i).toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
            if (MONTH_HEADERS.contains(norm)) monthFeeCols.add(i);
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
            if (!mapped.containsKey("monthlyFee") && !monthFeeCols.isEmpty()) {
                for (int m = monthFeeCols.size() - 1; m >= 0; m--) {
                    int idx = monthFeeCols.get(m);
                    if (idx < cells.size()) {
                        String val = cells.get(idx).replaceAll("[^0-9.]", "");
                        if (!val.isEmpty()) {
                            try {
                                double d = Double.parseDouble(val);
                                if (d > 0 && d <= 50000) {
                                    mapped.put("monthlyFee", String.valueOf(Math.round(d)));
                                    break;
                                }
                            } catch (NumberFormatException ignored) {}
                        }
                    }
                }
            }
            String rawName = str(mapped.get("name"), "");
            String normName = rawName.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
            if ((MONTH_HEADERS.contains(normName) || Set.of("total", "subtotal", "grandtotal").contains(normName))
                    && !hasSeatReference(mapped) && str(mapped.get("phone"), "").isEmpty()) {
                continue;
            }
            if (hasData) {
                rows.add(mapped);
            }
        }
        return rows;
    }

    private Map<Integer, String> detectHeaders(List<String> headers) {
        Map<Integer, String> map = new LinkedHashMap<>();
        Set<String> used = new HashSet<>();
        for (int i = 0; i < headers.size(); i++) {
            String norm = headers.get(i).toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
            if (norm.isEmpty() || MONTH_HEADERS.contains(norm)) continue;
            String field = null;
            if (norm.contains("seatcode") || norm.equals("code") || norm.equals("chair")) field = "seatCode";
            else if (norm.contains("seatno") || norm.contains("seatnum") || norm.contains("cabin") || norm.contains("chairno") || norm.contains("chairnum") || norm.equals("seat") || norm.equals("desk") || norm.equals("slot")) field = "seatNumber";
            else if (norm.contains("zone") || norm.contains("hall") || norm.contains("acnonac") || norm.equals("ac")) field = "zone";
            else if (norm.equals("name") || norm.contains("studentname") || norm.contains("fullname") || norm.contains("occupant") || norm.equals("student")) field = "name";
            else if (norm.contains("gender") || norm.equals("sex") || norm.equals("mf")) field = "gender";
            else if (norm.contains("phone") || norm.contains("mobile") || norm.contains("contact") || norm.contains("whatsapp")) field = "phone";
            else if (norm.contains("shift") || norm.contains("timing") || norm.contains("batch")) field = "shift";
            else if (norm.contains("feestatus") || norm.contains("paymentstatus") || norm.equals("paid") || norm.equals("due")) field = "feeStatus";
            else if (norm.equals("status") || norm.contains("seatstatus")) field = "status";
            else if (norm.contains("fee") || norm.contains("amount") || norm.contains("rent") || norm.contains("charges") || norm.contains("charge")) field = "monthlyFee";
            else if (norm.contains("locker")) field = "lockerNumber";
            else if (norm.contains("admission") || norm.contains("joined") || norm.contains("startdate") || norm.contains("joining")) field = "admissionDate";
            else if (norm.contains("valid") || norm.contains("expiry") || norm.contains("duedate") || norm.contains("renewal")) field = "validUntil";
            else if (norm.contains("exam") || norm.contains("target") || norm.contains("course") || norm.contains("prep")) field = "examTarget";
            else if (norm.contains("note") || norm.contains("remark") || norm.contains("comment")) field = "notes";
            if (field != null && !used.contains(field)) {
                map.put(i, field);
                used.add(field);
            }
        }
        for (int i = 0; i < headers.size(); i++) {
            if (map.containsKey(i)) continue;
            String norm = headers.get(i).toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "");
            if (!used.contains("admissionDate") && (norm.equals("datetime") || norm.equals("timestamp") || norm.equals("date"))) {
                map.put(i, "admissionDate");
                used.add("admissionDate");
            } else if (!used.contains("examTarget") && (norm.contains("qualification") || norm.contains("degree") || norm.contains("education"))) {
                map.put(i, "examTarget");
                used.add("examTarget");
            }
        }
        return map;
    }

    private int[] parseRequestedZoneAndIndex(Map<String, Object> row) {
        String rawCode = str(row.get("seatCode"), "");
        String rawNum = str(row.get("seatNumber"), "");
        String zone = normalizeZone(str(row.get("zone"), ""));
        String combined = !rawCode.isEmpty() ? rawCode : rawNum;
        if (combined.isEmpty()) return null;
        String upper = combined.toUpperCase(Locale.ROOT).replaceAll("[\\s_-]+", "");
        if (upper.startsWith("AC")) {
            Integer n = parsePositiveInt(upper.substring(2));
            if (n != null && n >= 1 && n <= 500) return new int[]{0, n};
        }
        if (upper.startsWith("NONAC") || upper.startsWith("NA")) {
            Integer n = parsePositiveInt(upper.replaceFirst("^(NONAC|NA)", ""));
            if (n != null && n >= 1 && n <= 500) return new int[]{1, n};
        }
        Integer n = parsePositiveInt(combined);
        if (n != null && n >= 1 && n <= 500 && !zone.isEmpty()) {
            return new int[]{"AC".equals(zone) ? 0 : 1, n};
        }
        return null;
    }

    private SeatEntity resolveTargetSeat(Map<String, Object> row, Map<Integer, SeatEntity> byNumber, Map<String, SeatEntity> byCode) {
        String rawCode = str(row.get("seatCode"), "");
        String rawNum = str(row.get("seatNumber"), "");
        String zone = normalizeZone(str(row.get("zone"), ""));

        String combined = !rawCode.isEmpty() ? rawCode : rawNum;
        if (combined.isEmpty()) return null;

        String upper = normalizeCode(combined);
        if (byCode.containsKey(upper)) return byCode.get(upper);

        int[] req = parseRequestedZoneAndIndex(row);
        if (req != null) {
            String codeKey = (req[0] == 0 ? "AC" : "NA") + String.format("%02d", req[1]);
            if (byCode.containsKey(codeKey)) return byCode.get(codeKey);
        }

        if (zone.isEmpty()) {
            Integer num = parsePositiveInt(combined);
            if (num != null) return byNumber.get(num);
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
        String upper = code.toUpperCase(Locale.ROOT).replaceAll("[\\s_]+", "").replace("-", "");
        if (upper.matches("^(AC|NONAC|NA)\\d+$")) {
            String prefix = upper.startsWith("AC") ? "AC" : "NA";
            Integer n = parsePositiveInt(upper.replaceFirst("^(AC|NONAC|NA)", ""));
            if (n != null && n > 0) {
                return prefix + String.format("%02d", n);
            }
        }
        return upper;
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

    @Transactional
    public synchronized List<SeatEntity> clearAllSeats() {
        captureUndoSnapshot();
        List<SeatEntity> allSeats = getAllSeats();
        for (SeatEntity s : allSeats) {
            clearSeatOccupant(s);
        }
        seatRepository.saveAll(allSeats);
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
