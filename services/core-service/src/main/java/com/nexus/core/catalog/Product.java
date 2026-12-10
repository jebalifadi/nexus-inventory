package com.nexus.core.catalog;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/** A sellable product (SKU) of a category, with its product-level attribute values. */
public record Product(Long id, Long categoryId, String sku, String name, Map<String, String> attributes) {

    public Product {
        attributes = Collections.unmodifiableMap(new LinkedHashMap<>(attributes));
    }

    /** What to call it on screen: without a real name (the name is only the SKU), its own details. */
    public String displayName() {
        if (!name.equals(sku) || attributes.isEmpty()) {
            return name;
        }
        return String.join(" ", attributes.values());
    }
}
