package com.nexus.core.layout;

import com.nexus.core.layout.PageLayout.Card;
import com.nexus.core.shared.BusinessRuleException;
import com.nexus.core.shared.NotFoundException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Saves how each person arranges a page, so it is the same on every computer. */
@Service
public class LayoutService {

    private static final Pattern NAME = Pattern.compile("[a-zA-Z-]{1,40}");
    private static final Set<String> SIZES = Set.of("SMALL", "WIDE");
    private static final int MAX_CARDS = 40;

    private final LayoutRepository repository;

    LayoutService(LayoutRepository repository) {
        this.repository = repository;
    }

    /** Your own layout if you have one, else the owner's, else the default. */
    @Transactional(readOnly = true)
    public PageLayout get(String username, String page) {
        requireName(page);
        List<Card> own = repository.find(userId(username), page);
        if (!own.isEmpty()) {
            return new PageLayout("OWN", own);
        }
        return repository.ownerWithLayout(page)
                .map(owner -> new PageLayout("OWNER", repository.find(owner, page)))
                .orElseGet(() -> new PageLayout("DEFAULT", List.of()));
    }

    @Transactional
    public PageLayout save(String username, String page, List<Card> cards) {
        requireName(page);
        if (cards == null || cards.isEmpty() || cards.size() > MAX_CARDS) {
            throw new BusinessRuleException("A layout needs between 1 and " + MAX_CARDS + " cards");
        }
        Set<String> seen = new HashSet<>();
        for (Card card : cards) {
            if (card == null || card.id() == null || !NAME.matcher(card.id()).matches() || !seen.add(card.id())) {
                throw new BusinessRuleException("Each card needs its own valid name");
            }
            if (!SIZES.contains(card.size())) {
                throw new BusinessRuleException("A card is either SMALL or WIDE");
            }
        }
        repository.replace(userId(username), page, cards);
        return new PageLayout("OWN", cards);
    }

    /** Back to the owner's layout, or the default. */
    @Transactional
    public void reset(String username, String page) {
        requireName(page);
        repository.delete(userId(username), page);
    }

    private long userId(String username) {
        return repository.userId(username)
                .orElseThrow(() -> new NotFoundException("User " + username + " not found"));
    }

    private static void requireName(String page) {
        if (page == null || !NAME.matcher(page).matches()) {
            throw new BusinessRuleException("Unknown page");
        }
    }
}
