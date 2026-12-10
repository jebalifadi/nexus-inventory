package com.nexus.core.layout;

import com.nexus.core.layout.PageLayout.Card;
import java.util.List;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Reads and writes page layouts with plain SQL. */
@Repository
class LayoutRepository {

    private final JdbcClient jdbc;

    LayoutRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    Optional<Long> userId(String username) {
        return jdbc.sql("SELECT id FROM users WHERE username = :username")
                .param("username", username)
                .query(Long.class)
                .optional();
    }

    List<Card> find(long userId, String page) {
        return jdbc.sql("""
                        SELECT card_id, visible, size FROM user_layout_cards
                        WHERE user_id = :userId AND page = :page ORDER BY position
                        """)
                .param("userId", userId)
                .param("page", page)
                .query((rs, n) -> new Card(rs.getString("card_id"), rs.getBoolean("visible"), rs.getString("size")))
                .list();
    }

    /** The first active owner who has arranged this page. */
    Optional<Long> ownerWithLayout(String page) {
        return jdbc.sql("""
                        SELECT u.id FROM users u
                        WHERE u.role = 'OWNER' AND u.active
                          AND EXISTS (SELECT 1 FROM user_layout_cards c WHERE c.user_id = u.id AND c.page = :page)
                        ORDER BY u.id LIMIT 1
                        """)
                .param("page", page)
                .query(Long.class)
                .optional();
    }

    void replace(long userId, String page, List<Card> cards) {
        delete(userId, page);
        int position = 0;
        for (Card card : cards) {
            jdbc.sql("""
                            INSERT INTO user_layout_cards (user_id, page, card_id, position, visible, size)
                            VALUES (:userId, :page, :cardId, :position, :visible, :size)
                            """)
                    .param("userId", userId)
                    .param("page", page)
                    .param("cardId", card.id())
                    .param("position", position++)
                    .param("visible", card.visible())
                    .param("size", card.size())
                    .update();
        }
    }

    void delete(long userId, String page) {
        jdbc.sql("DELETE FROM user_layout_cards WHERE user_id = :userId AND page = :page")
                .param("userId", userId)
                .param("page", page)
                .update();
    }
}
