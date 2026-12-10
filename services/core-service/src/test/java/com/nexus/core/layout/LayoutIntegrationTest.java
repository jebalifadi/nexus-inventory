package com.nexus.core.layout;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.nexus.core.layout.PageLayout.Card;
import com.nexus.core.security.Role;
import com.nexus.core.security.UserService;
import com.nexus.core.shared.BusinessRuleException;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.TestPropertySource;

/** Each person's arrangement of a page. Each test uses its own page: one shared database. */
@SpringBootTest
@TestPropertySource(properties = {
        "spring.datasource.url=jdbc:tc:postgresql:18-alpine:///nexus",
        "spring.datasource.username=test",
        "spring.datasource.password=test"
})
class LayoutIntegrationTest {

    private static final String PASSWORD = "a-long-enough-password";

    @Autowired
    private LayoutService layouts;

    @Autowired
    private UserService users;

    private static final List<Card> ARRANGED = List.of(new Card("chart", true, "WIDE"), new Card("kpis", false, "SMALL"));

    @Test
    void viewersFollowTheOwnerUntilTheyMakeTheirOwn() {
        users.createUser("layout-viewer", PASSWORD, Role.VIEWER);
        String page = "page-follow";
        assertThat(layouts.get("layout-viewer", page).source()).isEqualTo("DEFAULT");

        layouts.save("owner", page, ARRANGED);
        PageLayout followed = layouts.get("layout-viewer", page);
        assertThat(followed.source()).isEqualTo("OWNER");
        assertThat(followed.cards()).isEqualTo(ARRANGED);

        List<Card> own = List.of(new Card("kpis", true, "WIDE"));
        layouts.save("layout-viewer", page, own);
        assertThat(layouts.get("layout-viewer", page)).isEqualTo(new PageLayout("OWN", own));
        assertThat(layouts.get("owner", page).cards()).isEqualTo(ARRANGED); // the owner's is untouched

        layouts.reset("layout-viewer", page);
        assertThat(layouts.get("layout-viewer", page).source()).isEqualTo("OWNER");
        layouts.reset("owner", page);
        assertThat(layouts.get("owner", page).source()).isEqualTo("DEFAULT");
    }

    @Test
    void refusesALayoutThatMakesNoSense() {
        String page = "page-refuse";
        assertThatThrownBy(() -> layouts.save("owner", page, List.of())).isInstanceOf(BusinessRuleException.class);
        assertThatThrownBy(() -> layouts.save("owner", page, List.of(new Card("a", true, "HUGE"))))
                .isInstanceOf(BusinessRuleException.class);
        assertThatThrownBy(() -> layouts.save("owner", page,
                List.of(new Card("a", true, "WIDE"), new Card("a", true, "SMALL"))))
                .isInstanceOf(BusinessRuleException.class);
    }
}
