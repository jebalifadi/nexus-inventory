package com.nexus.core.layout;

import com.nexus.core.layout.PageLayout.Card;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** REST API for the signed-in person's own page layouts. Viewers may arrange their own too. */
@RestController
@RequestMapping("/api/v1/layouts")
class LayoutController {

    record LayoutChange(List<Card> cards) {
    }

    private final LayoutService layouts;

    LayoutController(LayoutService layouts) {
        this.layouts = layouts;
    }

    @GetMapping("/{page}")
    PageLayout get(@PathVariable("page") String page, Authentication user) {
        return layouts.get(user.getName(), page);
    }

    @PutMapping("/{page}")
    PageLayout save(@PathVariable("page") String page, @RequestBody LayoutChange change, Authentication user) {
        return layouts.save(user.getName(), page, change.cards());
    }

    @DeleteMapping("/{page}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void reset(@PathVariable("page") String page, Authentication user) {
        layouts.reset(user.getName(), page);
    }
}
