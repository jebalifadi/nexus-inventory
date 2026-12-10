-- Each person's arrangement of a page's cards. No rows means they follow the owner's, or the default.
CREATE TABLE user_layout_cards (
    user_id  BIGINT      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    page     VARCHAR(40) NOT NULL,
    card_id  VARCHAR(40) NOT NULL,
    position INTEGER     NOT NULL,
    visible  BOOLEAN     NOT NULL,
    size     VARCHAR(10) NOT NULL CHECK (size IN ('SMALL', 'WIDE')),
    PRIMARY KEY (user_id, page, card_id)
);
