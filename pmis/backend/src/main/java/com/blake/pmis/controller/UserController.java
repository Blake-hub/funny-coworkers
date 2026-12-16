package com.blake.pmis.controller;

import com.blake.pmis.dto.AuthDTO;
import com.blake.pmis.dto.LastTeamPreferenceRequest;
import com.blake.pmis.dto.UserDTO;
import com.blake.pmis.dto.UserPreferencesDTO;
import com.blake.pmis.entity.User;
import com.blake.pmis.service.UserPreferenceService;
import com.blake.pmis.service.UserService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/users")
@RequiredArgsConstructor
@Tag(name = "Users", description = "User management and authentication APIs")
public class UserController {

    private static final int MAX_BATCH_IMPORT_SIZE = 500;

    private final UserService userService;
    private final UserPreferenceService userPreferenceService;

    private User getCurrentUser() {
        var authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null) {
            return null;
        }
        Object principal = authentication.getPrincipal();
        return principal instanceof User ? (User) principal : null;
    }

    @GetMapping("/me/preferences")
    @Operation(summary = "Get preferences of the current user")
    public ResponseEntity<UserPreferencesDTO> getMyPreferences() {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(userPreferenceService.getPreferences(currentUser.getId()));
    }

    @PutMapping("/me/preferences/last-team")
    @Operation(summary = "Update the last team preference of the current user")
    public ResponseEntity<UserPreferencesDTO> updateLastTeam(
            @Valid @RequestBody LastTeamPreferenceRequest request) {
        User currentUser = getCurrentUser();
        if (currentUser == null) {
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }
        return ResponseEntity.ok(
                userPreferenceService.setLastTeam(currentUser.getId(), request.getTeamId()));
    }

    @GetMapping
    @Operation(summary = "Get all users")
    public ResponseEntity<List<UserDTO>> getAllUsers() {
        return ResponseEntity.ok(userService.getAllUsers());
    }

    @GetMapping("/{id}")
    @Operation(summary = "Get user by ID")
    public ResponseEntity<UserDTO> getUserById(@PathVariable Long id) {
        return ResponseEntity.ok(userService.getUserById(id));
    }

    @GetMapping("/email/{email}")
    @Operation(summary = "Get user by email")
    public ResponseEntity<UserDTO> getUserByEmail(@PathVariable String email) {
        return ResponseEntity.ok(userService.getUserByEmail(email));
    }

    @PostMapping
    @Operation(summary = "Create a new user")
    public ResponseEntity<UserDTO> createUser(@Valid @RequestBody UserDTO userDTO) {
        return ResponseEntity.status(HttpStatus.CREATED).body(userService.createUser(userDTO));
    }

    @PostMapping("/batch")
    @Operation(summary = "Batch create users from email list")
    public ResponseEntity<Map<String, Object>> batchCreateUsers(@RequestBody Map<String, Object> request) {
        @SuppressWarnings("unchecked")
        List<String> emails = (List<String>) request.get("emails");
        Integer orgId = (Integer) request.get("organizationId");
        if (emails == null || emails.isEmpty()) {
            throw new RuntimeException("Emails list is required");
        }
        if (emails.size() > MAX_BATCH_IMPORT_SIZE) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "At most " + MAX_BATCH_IMPORT_SIZE + " emails can be imported at once");
        }
        for (String email : emails) {
            if (email == null || email.length() > 100) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                        "Each email must be at most 100 characters");
            }
        }
        Long organizationId = orgId != null ? orgId.longValue() : 1L;
        List<UserDTO> created = userService.batchCreateUsers(emails, organizationId);
        Map<String, Object> response = new java.util.HashMap<>();
        response.put("created", created);
        response.put("totalRequested", emails.size());
        response.put("totalCreated", created.size());
        response.put("skipped", emails.size() - created.size());
        return ResponseEntity.ok(response);
    }

    @PutMapping("/{id}")
    @Operation(summary = "Update a user")
    public ResponseEntity<UserDTO> updateUser(@PathVariable Long id, @Valid @RequestBody UserDTO userDTO) {
        return ResponseEntity.ok(userService.updateUser(id, userDTO));
    }

    @DeleteMapping("/{id}")
    @Operation(summary = "Delete a user")
    public ResponseEntity<Void> deleteUser(@PathVariable Long id) {
        userService.deleteUser(id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/login")
    @Operation(summary = "User login")
    public ResponseEntity<Map<String, Object>> login(@Valid @RequestBody AuthDTO authDTO) {
        return ResponseEntity.ok(userService.login(authDTO));
    }

    @PostMapping("/{id}/change-password")
    @Operation(summary = "Change user password")
    public ResponseEntity<Void> changePassword(@PathVariable Long id, @RequestBody Map<String, String> request) {
        String currentPassword = request.get("currentPassword");
        String newPassword = request.get("newPassword");
        
        userService.changePassword(id, currentPassword, newPassword);
        return ResponseEntity.ok().build();
    }

    @PostMapping("/refresh")
    @Operation(summary = "Refresh JWT token")
    public ResponseEntity<Map<String, Object>> refresh(@RequestBody Map<String, String> request) {
        String token = request.get("token");
        if (token == null || token.isEmpty()) {
            throw new RuntimeException("Token is required");
        }
        return ResponseEntity.ok(userService.refreshToken(token));
    }
}