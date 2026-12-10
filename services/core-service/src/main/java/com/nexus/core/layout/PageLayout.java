package com.nexus.core.layout;

import java.util.List;

/**
 * How one person's page is arranged.
 *
 * @param source whose layout this is: OWN, OWNER (the owner's, used until someone makes their own) or DEFAULT
 * @param cards  in display order; empty for DEFAULT
 */
public record PageLayout(String source, List<Card> cards) {

    public PageLayout {
        cards = List.copyOf(cards);
    }

    public record Card(String id, boolean visible, String size) {
    }
}
