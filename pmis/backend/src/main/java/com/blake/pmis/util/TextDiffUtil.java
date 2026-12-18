package com.blake.pmis.util;

import java.util.ArrayList;
import java.util.List;

/**
 * Builds a compact inline diff between two rich-text values. The result is
 * escaped HTML where removed tokens are wrapped in {@code <del>} and inserted
 * tokens in {@code <ins>}, so the change history can highlight exactly what was
 * edited inside a description or a wiki body.
 */
public final class TextDiffUtil {

    /** Unchanged tokens kept before/after the edited region. */
    private static final int CONTEXT_TOKENS = 24;
    /** Upper bound for the LCS table; larger edits fall back to a coarse diff. */
    private static final long MAX_DP_CELLS = 4_000_000L;

    private TextDiffUtil() {
    }

    /**
     * @return escaped HTML with {@code <del>}/{@code <ins>} markers, or null
     *         when the two values carry the same plain text.
     */
    public static String diffHtml(String oldHtml, String newHtml) {
        String oldText = toPlainText(oldHtml);
        String newText = toPlainText(newHtml);
        if (oldText.equals(newText)) {
            return null;
        }

        List<String> oldTokens = tokenize(oldText);
        List<String> newTokens = tokenize(newText);

        int start = 0;
        int maxStart = Math.min(oldTokens.size(), newTokens.size());
        while (start < maxStart && oldTokens.get(start).equals(newTokens.get(start))) {
            start++;
        }

        int endOld = oldTokens.size();
        int endNew = newTokens.size();
        while (endOld > start && endNew > start
                && oldTokens.get(endOld - 1).equals(newTokens.get(endNew - 1))) {
            endOld--;
            endNew--;
        }

        int contextStart = Math.max(0, start - CONTEXT_TOKENS);
        int contextEnd = Math.min(oldTokens.size(), endOld + CONTEXT_TOKENS);

        StringBuilder html = new StringBuilder();
        if (contextStart > 0) {
            html.append('…');
        }
        appendPlain(html, oldTokens, contextStart, start);

        long cells = (long) (endOld - start) * (endNew - start);
        if (cells > MAX_DP_CELLS) {
            appendWrapped(html, "del", oldTokens, start, endOld);
            appendWrapped(html, "ins", newTokens, start, endNew);
        } else {
            appendDiff(html, oldTokens, start, endOld, newTokens, start, endNew);
        }

        appendPlain(html, oldTokens, endOld, contextEnd);
        if (contextEnd < oldTokens.size()) {
            html.append('…');
        }
        return html.toString();
    }

    private static void appendDiff(StringBuilder html,
                                   List<String> oldTokens, int oldStart, int oldEnd,
                                   List<String> newTokens, int newStart, int newEnd) {
        int n = oldEnd - oldStart;
        int m = newEnd - newStart;
        int[][] lcs = new int[n + 1][m + 1];
        for (int i = n - 1; i >= 0; i--) {
            for (int j = m - 1; j >= 0; j--) {
                lcs[i][j] = oldTokens.get(oldStart + i).equals(newTokens.get(newStart + j))
                        ? lcs[i + 1][j + 1] + 1
                        : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
            }
        }

        StringBuilder plain = new StringBuilder();
        StringBuilder removed = new StringBuilder();
        StringBuilder added = new StringBuilder();
        int i = 0;
        int j = 0;
        while (i < n && j < m) {
            if (oldTokens.get(oldStart + i).equals(newTokens.get(newStart + j))) {
                flush(html, plain, removed, added);
                plain.append(oldTokens.get(oldStart + i));
                i++;
                j++;
            } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
                removed.append(oldTokens.get(oldStart + i));
                i++;
            } else {
                added.append(newTokens.get(newStart + j));
                j++;
            }
        }
        while (i < n) {
            removed.append(oldTokens.get(oldStart + i));
            i++;
        }
        while (j < m) {
            added.append(newTokens.get(newStart + j));
            j++;
        }
        flush(html, plain, removed, added);
    }

    private static void flush(StringBuilder html, StringBuilder plain,
                              StringBuilder removed, StringBuilder added) {
        if (removed.length() > 0) {
            appendRun(html, "del", removed);
            removed.setLength(0);
        }
        if (added.length() > 0) {
            appendRun(html, "ins", added);
            added.setLength(0);
        }
        if (plain.length() > 0) {
            html.append(escape(plain.toString()));
            plain.setLength(0);
        }
    }

    /**
     * Whitespace-only edits are kept as plain text so that the history does not
     * show empty strikethrough or highlight fragments.
     */
    private static void appendRun(StringBuilder html, String tag, StringBuilder run) {
        String value = run.toString();
        if (value.trim().isEmpty()) {
            html.append(escape(value));
            return;
        }
        html.append('<').append(tag).append('>')
                .append(escape(value))
                .append("</").append(tag).append('>');
    }

    private static void appendPlain(StringBuilder html, List<String> tokens, int from, int to) {
        if (from >= to) {
            return;
        }
        StringBuilder buffer = new StringBuilder();
        for (int i = from; i < to; i++) {
            buffer.append(tokens.get(i));
        }
        html.append(escape(buffer.toString()));
    }

    private static void appendWrapped(StringBuilder html, String tag,
                                      List<String> tokens, int from, int to) {
        if (from >= to) {
            return;
        }
        StringBuilder buffer = new StringBuilder();
        for (int i = from; i < to; i++) {
            buffer.append(tokens.get(i));
        }
        html.append('<').append(tag).append('>')
                .append(escape(buffer.toString()))
                .append("</").append(tag).append('>');
    }

    private static List<String> tokenize(String text) {
        List<String> tokens = new ArrayList<>();
        int i = 0;
        while (i < text.length()) {
            char c = text.charAt(i);
            int j = i + 1;
            if (Character.isWhitespace(c)) {
                while (j < text.length() && Character.isWhitespace(text.charAt(j))) {
                    j++;
                }
            } else if (isWordChar(c)) {
                while (j < text.length() && isWordChar(text.charAt(j))) {
                    j++;
                }
            }
            tokens.add(text.substring(i, j));
            i = j;
        }
        return tokens;
    }

    /**
     * Latin words and numbers stay grouped, while CJK characters are compared
     * one by one so that a single replaced character is still highlighted.
     */
    private static boolean isWordChar(char c) {
        if (c == '_') {
            return true;
        }
        return Character.isLetterOrDigit(c) && !isCjk(c);
    }

    private static boolean isCjk(char c) {
        Character.UnicodeScript script = Character.UnicodeScript.of(c);
        return script == Character.UnicodeScript.HAN
                || script == Character.UnicodeScript.HIRAGANA
                || script == Character.UnicodeScript.KATAKANA
                || script == Character.UnicodeScript.HANGUL;
    }

    private static String toPlainText(String html) {
        if (html == null || html.isBlank()) {
            return "";
        }
        String text = html
                .replaceAll("(?i)<br\\s*/?>", "\n")
                .replaceAll("(?i)</(p|div|li|h[1-6]|tr|blockquote)>", "\n")
                .replaceAll("<[^>]+>", "");
        text = text.replace("&nbsp;", " ")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&quot;", "\"")
                .replace("&#39;", "'")
                .replace("&amp;", "&");
        return text.replaceAll("\n{3,}", "\n\n").trim();
    }

    private static String escape(String value) {
        return value.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("\n", "<br/>");
    }
}
