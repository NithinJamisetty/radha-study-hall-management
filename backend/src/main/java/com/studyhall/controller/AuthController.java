package com.studyhall.controller;

import com.studyhall.model.AdminSecurityConfig;
import com.studyhall.service.AuthSessionService;
import com.studyhall.service.TotpService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthSessionService authSessionService;
    private final TotpService totpService;

    public AuthController(AuthSessionService authSessionService, TotpService totpService) {
        this.authSessionService = authSessionService;
        this.totpService = totpService;
    }

    @GetMapping("/status")
    public ResponseEntity<Map<String, Object>> getAuthStatus(HttpServletRequest request) {
        AdminSecurityConfig cfg = authSessionService.getOrCreateConfig();
        boolean authenticated = authSessionService.isRequestAuthenticated(request);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("authenticated", authenticated);
        body.put("setupRequired", !cfg.isSetupCompleted());
        body.put("username", cfg.getUsername());
        body.put("totpEnabled", cfg.isTotpEnabled());
        if (cfg.getLockedUntil() != null && Instant.now().isBefore(cfg.getLockedUntil())) {
            body.put("lockedUntilEpochMs", cfg.getLockedUntil().toEpochMilli());
        }
        return ResponseEntity.ok(body);
    }

    /**
     * Reveals pending Google Authenticator secret ONLY before first-time setup is completed.
     * Once setup completes, the secret is never sent over HTTP again.
     */
    @GetMapping("/setup-info")
    public ResponseEntity<?> getSetupInfo() {
        AdminSecurityConfig cfg = authSessionService.getOrCreateConfig();
        if (cfg.isSetupCompleted()) {
            return ResponseEntity.status(403).body(Map.of(
                    "error", "Setup already completed. TOTP secret is locked on the server."
            ));
        }

        String uri = totpService.buildOtpAuthUri(
                "Radha Study Hall",
                cfg.getUsername(),
                cfg.getTotpSecret()
        );
        return ResponseEntity.ok(Map.of(
                "username", cfg.getUsername(),
                "manualKey", cfg.getTotpSecret(),
                "otpauthUri", uri
        ));
    }

    @PostMapping("/complete-setup")
    public ResponseEntity<?> completeSetup(
            @RequestBody Map<String, String> payload,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        try {
            String password = payload.get("password");
            String totpCode = payload.get("totpCode");
            String token = authSessionService.completeFirstTimeSetup(password, totpCode);
            setSessionCookie(request, response, token, Duration.ofDays(14));
            return ResponseEntity.ok(Map.of(
                    "authenticated", true,
                    "username", "admin"
            ));
        } catch (IllegalArgumentException | IllegalStateException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @PostMapping("/login")
    public ResponseEntity<?> login(
            @RequestBody Map<String, Object> payload,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        try {
            String password = payload.get("password") != null ? String.valueOf(payload.get("password")) : "";
            String totpCode = payload.get("totpCode") != null ? String.valueOf(payload.get("totpCode")) : "";
            boolean rememberMe = Boolean.TRUE.equals(payload.get("rememberMe"));

            String token = authSessionService.login(password, totpCode, rememberMe);
            Duration maxAge = rememberMe ? Duration.ofDays(14) : Duration.ofHours(12);
            setSessionCookie(request, response, token, maxAge);
            return ResponseEntity.ok(Map.of(
                    "authenticated", true,
                    "username", "admin"
            ));
        } catch (SecurityException locked) {
            return ResponseEntity.status(429).body(Map.of("error", locked.getMessage()));
        } catch (IllegalArgumentException | IllegalStateException ex) {
            return ResponseEntity.status(401).body(Map.of("error", ex.getMessage()));
        }
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logout(HttpServletRequest request, HttpServletResponse response) {
        clearSessionCookie(request, response);
        return ResponseEntity.ok(Map.of("authenticated", false));
    }

    private void setSessionCookie(
            HttpServletRequest request,
            HttpServletResponse response,
            String token,
            Duration maxAge
    ) {
        boolean secure = isSecureRequest(request);
        ResponseCookie cookie = ResponseCookie.from(AuthSessionService.SESSION_COOKIE_NAME, token)
                .httpOnly(true)
                .secure(secure)
                .path("/")
                .maxAge(maxAge)
                .sameSite("Lax")
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private void clearSessionCookie(HttpServletRequest request, HttpServletResponse response) {
        boolean secure = isSecureRequest(request);
        ResponseCookie cookie = ResponseCookie.from(AuthSessionService.SESSION_COOKIE_NAME, "")
                .httpOnly(true)
                .secure(secure)
                .path("/")
                .maxAge(0)
                .sameSite("Lax")
                .build();
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
    }

    private boolean isSecureRequest(HttpServletRequest request) {
        if (request.isSecure()) return true;
        String forwardedProto = request.getHeader("X-Forwarded-Proto");
        return "https".equalsIgnoreCase(forwardedProto);
    }
}
