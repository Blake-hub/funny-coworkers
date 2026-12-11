package com.blake.pmis.service;

import com.blake.pmis.dto.IssueReactionDTO;
import com.blake.pmis.entity.IssueReaction;
import com.blake.pmis.entity.User;
import com.blake.pmis.repository.IssueReactionRepository;
import com.blake.pmis.repository.IssueRepository;
import com.blake.pmis.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.stream.Collectors;

/** Emoji reactions on issues. Each user may add a given emoji once. */
@Service
@RequiredArgsConstructor
public class IssueReactionService {

    private final IssueReactionRepository issueReactionRepository;
    private final IssueRepository issueRepository;
    private final UserRepository userRepository;

    @Transactional(readOnly = true)
    public List<IssueReactionDTO> getReactions(Long issueId) {
        requireIssue(issueId);
        return issueReactionRepository.findByIssueIdOrderByCreatedAtAsc(issueId).stream()
                .map(this::toDTO)
                .collect(Collectors.toList());
    }

    /** Adds the reaction, or removes it when the same user already reacted with that emoji. */
    @Transactional
    public List<IssueReactionDTO> toggleReaction(Long issueId, String emoji, User user) {
        if (user == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Authentication required");
        }
        requireIssue(issueId);
        if (emoji == null || emoji.isBlank()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Emoji is required");
        }
        String value = emoji.trim();
        issueReactionRepository.findByIssueIdAndUserIdAndEmoji(issueId, user.getId(), value)
                .ifPresentOrElse(
                        issueReactionRepository::delete,
                        () -> issueReactionRepository.save(IssueReaction.builder()
                                .issueId(issueId)
                                .userId(user.getId())
                                .emoji(value)
                                .build()));
        return getReactions(issueId);
    }

    private IssueReactionDTO toDTO(IssueReaction reaction) {
        return IssueReactionDTO.builder()
                .id(reaction.getId())
                .issueId(reaction.getIssueId())
                .emoji(reaction.getEmoji())
                .userId(reaction.getUserId())
                .userName(userRepository.findById(reaction.getUserId())
                        .map(User::getName).orElse(null))
                .createdAt(reaction.getCreatedAt())
                .build();
    }

    private void requireIssue(Long issueId) {
        if (issueId == null || !issueRepository.existsById(issueId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Issue not found with id: " + issueId);
        }
    }
}
