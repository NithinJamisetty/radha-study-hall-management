package com.studyhall.model;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "admin_security_config")
public class AdminSecurityConfig {

    @Id
    private String id = "PRIMARY_ADMIN";

    @Column(nullable = false)
    private String username = "admin";

    private String passwordHash;

    @Column(nullable = false)
    private String totpSecret;

    private boolean totpEnabled = true;

    private boolean setupCompleted = false;

    private int failedAttempts = 0;

    private Instant lockedUntil;

    @Column(nullable = false)
    private String sessionSigningSecret;

    private Instant updatedAt = Instant.now();

    public AdminSecurityConfig() {}

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getUsername() { return username; }
    public void setUsername(String username) { this.username = username; }

    public String getPasswordHash() { return passwordHash; }
    public void setPasswordHash(String passwordHash) { this.passwordHash = passwordHash; }

    public String getTotpSecret() { return totpSecret; }
    public void setTotpSecret(String totpSecret) { this.totpSecret = totpSecret; }

    public boolean isTotpEnabled() { return totpEnabled; }
    public void setTotpEnabled(boolean totpEnabled) { this.totpEnabled = totpEnabled; }

    public boolean isSetupCompleted() { return setupCompleted; }
    public void setSetupCompleted(boolean setupCompleted) { this.setupCompleted = setupCompleted; }

    public int getFailedAttempts() { return failedAttempts; }
    public void setFailedAttempts(int failedAttempts) { this.failedAttempts = failedAttempts; }

    public Instant getLockedUntil() { return lockedUntil; }
    public void setLockedUntil(Instant lockedUntil) { this.lockedUntil = lockedUntil; }

    public String getSessionSigningSecret() { return sessionSigningSecret; }
    public void setSessionSigningSecret(String sessionSigningSecret) {
        this.sessionSigningSecret = sessionSigningSecret;
    }

    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
