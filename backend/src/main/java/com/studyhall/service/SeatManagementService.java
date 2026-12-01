package com.studyhall.service;

import com.studyhall.model.SeatEntity;
import com.studyhall.repository.SeatRepository;
import jakarta.annotation.PostConstruct;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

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
    public SeatEntity assignSeat(int seatNumber, Map<String, Object> occupant) {
        SeatEntity seat = seatRepository.findById(seatNumber)
                .orElseThrow(() -> new IllegalArgumentException("Seat not found: " + seatNumber));

        seat.setStatus("OCCUPIED");
        seat.setOccupantName(str(occupant.get("name"), "Student"));
        seat.setGender("female".equalsIgnoreCase(str(occupant.get("gender"), "male")) ? "female" : "male");
        seat.setPhone(str(occupant.get("phone"), "+91 9800000000"));
        seat.setShift(str(occupant.get("shift"), "Full Day"));

        int fee = seat.isAcZone() ? 2200 : 1500;
        if (occupant.get("monthlyFee") instanceof Number n) {
            fee = n.intValue();
        }
        seat.setMonthlyFee(fee);
        seat.setFeeStatus("PENDING".equalsIgnoreCase(str(occupant.get("feeStatus"), "PAID")) ? "PENDING" : "PAID");
        seat.setLockerNumber(blankToNull(str(occupant.get("lockerNumber"), "")));
        seat.setAdmissionDate(str(occupant.get("admissionDate"), LocalDate.now().toString()));
        seat.setValidUntil(str(occupant.get("validUntil"), LocalDate.now().plusDays(30).toString()));
        seat.setExamTarget(str(occupant.get("examTarget"), "Competitive Exams"));
        seat.setNotes(blankToNull(str(occupant.get("notes"), "")));

        return seatRepository.save(seat);
    }

    @Transactional
    public SeatEntity vacateSeat(int seatNumber) {
        SeatEntity seat = seatRepository.findById(seatNumber)
                .orElseThrow(() -> new IllegalArgumentException("Seat not found: " + seatNumber));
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
        return seatRepository.save(seat);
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
