package com.studyhall.model;

import jakarta.persistence.*;

@Entity
@Table(name = "study_seats")
public class SeatEntity {

    @Id
    private Integer seatNumber; // 1..100

    @Column(nullable = false, unique = true)
    private String seatCode; // AC-01..AC-55, NA-01..NA-45

    @Column(nullable = false)
    private String zone; // AC or NON_AC

    @Column(nullable = false)
    private String hall;

    @Column(nullable = false)
    private String rowLabel;

    private int colIndex;
    private boolean acZone;
    private boolean hasPowerSocket;

    @Column(nullable = false)
    private String status; // OCCUPIED or EMPTY

    private String occupantName;
    private String gender; // male or female
    private String phone;
    private String shift;
    private Integer monthlyFee;
    private String feeStatus; // PAID or PENDING
    private String lockerNumber;
    private String admissionDate;
    private String validUntil;
    private String examTarget;
    private String notes;

    @Column(columnDefinition = "TEXT")
    private String secondaryOccupantJson;

    public SeatEntity() {}

    public Integer getSeatNumber() { return seatNumber; }
    public void setSeatNumber(Integer seatNumber) { this.seatNumber = seatNumber; }

    public String getSeatCode() { return seatCode; }
    public void setSeatCode(String seatCode) { this.seatCode = seatCode; }

    public String getZone() { return zone; }
    public void setZone(String zone) { this.zone = zone; }

    public String getHall() { return hall; }
    public void setHall(String hall) { this.hall = hall; }

    public String getRowLabel() { return rowLabel; }
    public void setRowLabel(String rowLabel) { this.rowLabel = rowLabel; }

    public int getColIndex() { return colIndex; }
    public void setColIndex(int colIndex) { this.colIndex = colIndex; }

    public boolean isAcZone() { return acZone; }
    public void setAcZone(boolean acZone) { this.acZone = acZone; }

    public boolean isHasPowerSocket() { return hasPowerSocket; }
    public void setHasPowerSocket(boolean hasPowerSocket) { this.hasPowerSocket = hasPowerSocket; }

    public String getStatus() { return status; }
    public void setStatus(String status) { this.status = status; }

    public String getOccupantName() { return occupantName; }
    public void setOccupantName(String occupantName) { this.occupantName = occupantName; }

    public String getGender() { return gender; }
    public void setGender(String gender) { this.gender = gender; }

    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }

    public String getShift() { return shift; }
    public void setShift(String shift) { this.shift = shift; }

    public Integer getMonthlyFee() { return monthlyFee; }
    public void setMonthlyFee(Integer monthlyFee) { this.monthlyFee = monthlyFee; }

    public String getFeeStatus() { return feeStatus; }
    public void setFeeStatus(String feeStatus) { this.feeStatus = feeStatus; }

    public String getLockerNumber() { return lockerNumber; }
    public void setLockerNumber(String lockerNumber) { this.lockerNumber = lockerNumber; }

    public String getAdmissionDate() { return admissionDate; }
    public void setAdmissionDate(String admissionDate) { this.admissionDate = admissionDate; }

    public String getValidUntil() { return validUntil; }
    public void setValidUntil(String validUntil) { this.validUntil = validUntil; }

    public String getExamTarget() { return examTarget; }
    public void setExamTarget(String examTarget) { this.examTarget = examTarget; }

    public String getNotes() { return notes; }
    public void setNotes(String notes) { this.notes = notes; }

    public String getSecondaryOccupantJson() { return secondaryOccupantJson; }
    public void setSecondaryOccupantJson(String secondaryOccupantJson) { this.secondaryOccupantJson = secondaryOccupantJson; }
}
