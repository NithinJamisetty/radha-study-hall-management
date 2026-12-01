package com.studyhall.service;

import com.studyhall.model.AdminSecurityConfig;
import com.studyhall.repository.AdminSecurityConfigRepository;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.temporal.ChronoUnit;

@Service
public class AuthSessionService {

    public static final String SESSION_COOKIE_NAME = "RADHA_ADMIN_SESSION";
    private static final String CONFIG_ID = "PRIMARY_ADMIN";
    private static final int MAX_FAILED_ATTEMPTS = 5;
    private static final long LOCKOUT_MINUTES = 5;

    private final AdminSecurityConfigRepository repo;
    private final TotpService totpService;

    public AuthSessionService(AdminSecurityConfigRepository repo, TotpService totpService) {
        this.repo = repo;
        this.totpService = totpService;
    }

    public synchronized AdminSecurityConfig getOrCreateConfig() {
        AdminSecurityConfig cfg = repo.findById(CONFIG_ID).orElseGet(() -> {
            AdminSecurityConfig created = new AdminSecurityConfig();
            created.setId(CONFIG_ID);
            created.setUsername("admin");
            created.setTotpSecret(totpService.generateTotpSecret());
            created.setSessionSigningSecret(totpService.generateSessionSigningSecret());
            created.setTotpEnabled(true);
            created.setSetupCompleted(false);
            return repo.save(created);
        });

        String envPassHash = System.getenv("RADHA_ADMIN_PASS_HASH");
        String envTotpSecret = System.getenv("RADHA_ADMIN_TOTP_SECRET");
        String envSessionSecret = System.getenv("RADHA_SESSION_SECRET");

        boolean changed = false;
        if (envPassHash != null && !envPassHash.isBlank() && !envPassHash.equals(cfg.getPasswordHash())) {
            cfg.setPasswordHash(envPassHash.trim());
            cfg.setSetupCompleted(true);
            changed = true;
        }
        if (envTotpSecret != null && !envTotpSecret.isBlank() && !envTotpSecret.trim().equals(cfg.getTotpSecret())) {
            cfg.setTotpSecret(envTotpSecret.trim().toUpperCase());
            cfg.setTotpEnabled(true);
            changed = true;
        }
        if (envSessionSecret != null && !envSessionSecret.isBlank() && !envSessionSecret.trim().equals(cfg.getSessionSigningSecret())) {
            cfg.setSessionSigningSecret(envSessionSecret.trim());
            changed = true;
        }
        if (changed) {
            cfg.setUpdatedAt(Instant.now());
            return repo.save(cfg);
        }
        return cfg;
    }

    public boolean isRequestAuthenticated(HttpServletRequest request) {
        AdminSecurityConfig cfg = getOrCreateConfig();
        if (!cfg.isSetupCompleted()) {
            return false;
        }
        String token = extractToken(request);
        if (token == null || token.isBlank()) {
            return false;
        }
        String username = totpService.verifyAndExtractUsername(token, cfg.getSessionSigningSecret());
        return username != null && username.equals(cfg.getUsername());
    }

    public String extractToken(HttpServletRequest request) {
        if (request.getCookies() != null) {
            for (Cookie cookie : request.getCookies()) {
                if (SESSION_COOKIE_NAME.equals(cookie.getName()) && cookie.getValue() != null) {
                    return cookie.getValue();
                }
            }
        }
        String authHeader = request.getHeader("Authorization");
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            return authHeader.substring(7).trim();
        }
        return null;
    }

    public synchronized String completeFirstTimeSetup(String rawPassword, String totpCode) {
        AdminSecurityConfig cfg = getOrCreateConfig();
        if (cfg.isSetupCompleted()) {
            throw new IllegalStateException("Admin security setup is already completed.");
        }
        if (rawPassword == null || rawPassword.length() < 8) {
            throw new IllegalArgumentException("Password must be at least 8 characters.");
        }
        if (!totpService.verifyTotpCode(cfg.getTotpSecret(), totpCode)) {
            throw new IllegalArgumentException("Invalid 6-digit Google Authenticator code.");
        }
        cfg.setPasswordHash(totpService.hashPassword(rawPassword));
        cfg.setSetupCompleted(true);
        cfg.setTotpEnabled(true);
        cfg.setFailedAttempts(0);
        cfg.setLockedUntil(null);
        cfg.setUpdatedAt(Instant.now());
        repo.save(cfg);

        long exp = Instant.now().plus(14, ChronoUnit.DAYS).getEpochSecond();
        return totpService.createSessionToken(cfg.getUsername(), exp, cfg.getSessionSigningSecret());
    }

    public synchronized String login(String rawPassword, String totpCode, boolean rememberMe) {
        AdminSecurityConfig cfg = getOrCreateConfig();
        if (!cfg.isSetupCompleted()) {
            throw new IllegalStateException("First-time security setup required.");
        }

        if (cfg.getLockedUntil() != null && Instant.now().isBefore(cfg.getLockedUntil())) {
            long secondsLeft = ChronoUnit.SECONDS.between(Instant.now(), cfg.getLockedUntil());
            throw new SecurityException("Too many attempts. Try again in " + Math.max(1, secondsLeft) + " seconds.");
        }

        boolean passwordOk = totpService.verifyPassword(rawPassword, cfg.getPasswordHash());
        boolean totpOk = !cfg.isTotpEnabled() || totpService.verifyTotpCode(cfg.getTotpSecret(), totpCode);

        if (!passwordOk || !totpOk) {
            int attempts = cfg.getFailedAttempts() + 1;
            cfg.setFailedAttempts(attempts);
            if (attempts >= MAX_FAILED_ATTEMPTS) {
                cfg.setLockedUntil(Instant.now().plus(LOCKOUT_MINUTES, ChronoUnit.MINUTES));
                cfg.setFailedAttempts(0);
            }
            cfg.setUpdatedAt(Instant.now());
            repo.save(cfg);
            throw new IllegalArgumentException("Invalid password or Google Authenticator code.");
        }

        cfg.setFailedAttempts(0);
        cfg.setLockedUntil(null);
        cfg.setUpdatedAt(Instant.now());
        repo.save(cfg);

        long durationHours = rememberMe ? 24L * 14 : 12L;
        long exp = Instant.now().plus(durationHours, ChronoUnit.HOURS).getEpochSecond();
        return totpService.createSessionToken(cfg.getUsername(), exp, cfg.getSessionSigningSecret());
    }

    public synchronized String rotateSigningKeyOnLogoutAll() {
        AdminSecurityConfig cfg = getOrCreateConfig();
        cfg.setSessionSigningSecret(totpService.generateSessionSigningSecret());
        cfg.setUpdatedAt(Instant.now());
        repo.save(cfg);
        return cfg.getUsername();
    }
}
