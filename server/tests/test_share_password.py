import unittest

import gateway_core


class SharePasswordPolicy(unittest.TestCase):
    def test_empty_is_rejected(self):
        self.assertEqual(gateway_core.share_password_problem(""), "password_empty")
        self.assertEqual(gateway_core.share_password_problem("   "), "password_empty")
        self.assertEqual(gateway_core.share_password_problem(None), "password_empty")

    def test_short_is_rejected_with_a_reason(self):
        self.assertEqual(gateway_core.share_password_problem("abc"), "password_too_short")
        self.assertEqual(gateway_core.share_password_problem("a" * (gateway_core.SHARE_PASSWORD_MIN - 1)), "password_too_short")

    def test_the_floor_itself_is_allowed(self):
        self.assertIsNone(gateway_core.share_password_problem("a" * gateway_core.SHARE_PASSWORD_MIN))

    def test_generated_passwords_clear_the_floor(self):
        # secrets.token_urlsafe(9) is what the gateway used to generate on its own;
        # raising the floor must not make its own output invalid.
        import secrets
        for _ in range(50):
            self.assertIsNone(gateway_core.share_password_problem(secrets.token_urlsafe(9)))


if __name__ == "__main__":
    unittest.main()
