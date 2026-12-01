package com.studyhall.config;

import com.studyhall.service.AuthSessionService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Enforces signed HttpOnly cookie authentication across all protected /api/** routes.
 * Prevents leaking student names, phones, fees, chat logs, or reports to unauthenticated clients.
 */
@Component
@Order(1)
public class AuthSessionFilter extends OncePerRequestFilter {

    private final AuthSessionService authSessionService;

    public AuthSessionFilter(AuthSessionService authSessionService) {
        this.authSessionService = authSessionService;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {

        // Standard baseline security headers
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

        String path = request.getRequestURI();

        // Allow CORS preflight and public auth endpoints
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())
                || path == null
                || !path.startsWith("/api/")
                || path.startsWith("/api/auth/")) {
            filterChain.doFilter(request, response);
            return;
        }

        // Prevent caching sensitive student/hall API data
        response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        response.setHeader("Pragma", "no-cache");

        if (!authSessionService.isRequestAuthenticated(request)) {
            response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
            response.setContentType("application/json");
            response.getWriter().write("{\"error\":\"Authentication required\",\"code\":\"UNAUTHORIZED\"}");
            return;
        }

        filterChain.doFilter(request, response);
    }
}
