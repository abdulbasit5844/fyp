import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../state/auth_state.dart';
import '../widgets.dart';

/// Sign-in and registration (FR5.1, FR5.2) on one screen with a mode toggle.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _form = GlobalKey<FormState>();
  final _server = TextEditingController();
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _register = false;
  bool _busy = false;
  bool _obscure = true;
  bool _editServer = false; // the address field shows only when the user wants to change it
  String? _error;

  @override
  void initState() {
    super.initState();
    _server.text = context.read<AuthState>().tokens.serverUrl;
  }

  Future<void> _submit() async {
    if (Uri.tryParse(_server.text)?.hasScheme != true) setState(() => _editServer = true);
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    final auth = context.read<AuthState>();
    try {
      if (_register) {
        await auth.register(_server.text, _name.text, _email.text, _password.text);
      } else {
        await auth.login(_server.text, _email.text, _password.text);
      }
    } catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _forgot() => showModalBottomSheet<void>(
        context: context,
        builder: (c) => Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 24, 32),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('Forgot your password?', style: Theme.of(c).textTheme.titleLarge),
            const SizedBox(height: 12),
            const Text('Family members and guests: ask the vehicle owner to reset it under Family & guests.'),
            const SizedBox(height: 12),
            const Text('Owner: on the vehicle unit, run'),
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Theme.of(c).colorScheme.surfaceContainerHighest,
                borderRadius: BorderRadius.circular(10),
              ),
              child: const SelectableText('cd ~/dms/backend && npm run reset-password -- your@email',
                  style: TextStyle(fontFamily: 'Menlo', fontFamilyFallback: ['monospace'], fontSize: 14)),
            ),
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final muted = theme.colorScheme.onSurfaceVariant;
    final host = Uri.tryParse(_server.text)?.authority;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: AutofillGroup(
                child: Form(
                  key: _form,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const Align(alignment: Alignment.centerLeft, child: AppMark(size: 52)),
                      const SizedBox(height: 28),
                      Text(_register ? 'Create your account' : 'Sign in', style: theme.textTheme.headlineMedium),
                      const SizedBox(height: 6),
                      Text(
                        _register
                            ? 'You will be the owner of this vehicle unit.'
                            : 'Driver Safety keeps watch while you drive.',
                        style: theme.textTheme.bodyLarge?.copyWith(color: muted),
                      ),
                      const SizedBox(height: 28),
                      if (_editServer) ...[
                        TextFormField(
                          controller: _server,
                          autofocus: true,
                          decoration: const InputDecoration(
                            labelText: 'Vehicle unit address',
                            helperText: 'On the unit\'s Wi-Fi: http://raspberrypi.local:3000, or its IP, e.g. http://10.204.129.249:3000',
                            helperMaxLines: 2,
                            prefixIcon: Icon(Icons.router_outlined),
                          ),
                          keyboardType: TextInputType.url,
                          autocorrect: false,
                          onChanged: (_) => setState(() {}),
                          validator: (v) =>
                              Uri.tryParse(v ?? '')?.hasScheme == true ? null : 'Enter a URL like http://raspberrypi.local:3000',
                        ),
                        const SizedBox(height: 12),
                      ],
                      if (_register) ...[
                        TextFormField(
                          controller: _name,
                          decoration: const InputDecoration(labelText: 'Full name', prefixIcon: Icon(Icons.person_outline)),
                          textCapitalization: TextCapitalization.words,
                          autofillHints: const [AutofillHints.name],
                          validator: (v) => (v ?? '').trim().isEmpty ? 'Enter your name' : null,
                        ),
                        const SizedBox(height: 12),
                      ],
                      TextFormField(
                        controller: _email,
                        decoration: const InputDecoration(labelText: 'Email', prefixIcon: Icon(Icons.mail_outline)),
                        keyboardType: TextInputType.emailAddress,
                        autocorrect: false,
                        autofillHints: const [AutofillHints.email],
                        validator: (v) => RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch((v ?? '').trim())
                            ? null
                            : 'Enter a valid email address',
                      ),
                      const SizedBox(height: 12),
                      TextFormField(
                        controller: _password,
                        obscureText: _obscure,
                        autofillHints: [_register ? AutofillHints.newPassword : AutofillHints.password],
                        decoration: InputDecoration(
                          labelText: 'Password',
                          prefixIcon: const Icon(Icons.lock_outline),
                          suffixIcon: IconButton(
                            tooltip: _obscure ? 'Show password' : 'Hide password',
                            icon: Icon(_obscure ? Icons.visibility_outlined : Icons.visibility_off_outlined),
                            onPressed: () => setState(() => _obscure = !_obscure),
                          ),
                        ),
                        validator: (v) => (v ?? '').length < 8 ? 'At least 8 characters' : null,
                        onFieldSubmitted: (_) => _register ? null : _submit(),
                      ),
                      if (_register) ...[
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _confirm,
                          obscureText: _obscure,
                          decoration:
                              const InputDecoration(labelText: 'Confirm password', prefixIcon: Icon(Icons.lock_outline)),
                          validator: (v) => v != _password.text ? 'Passwords do not match' : null,
                        ),
                      ] else
                        Align(
                          alignment: Alignment.centerRight,
                          child: TextButton(onPressed: _forgot, child: const Text('Forgot password?')),
                        ),
                      if (_error != null) ...[
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: theme.colorScheme.error.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Icon(Icons.error_outline, size: 20, color: theme.colorScheme.error),
                            const SizedBox(width: 10),
                            Expanded(child: Text(_error!, style: TextStyle(color: theme.colorScheme.error))),
                          ]),
                        ),
                      ],
                      SizedBox(height: _register ? 24 : 12),
                      FilledButton(
                        onPressed: _busy ? null : _submit,
                        style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
                        child: _busy
                            ? SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(strokeWidth: 2, color: theme.colorScheme.onPrimary))
                            : Text(_register ? 'Create account' : 'Sign in'),
                      ),
                      const SizedBox(height: 20),
                      Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                        Text(_register ? 'Already have an account?' : 'New here?',
                            style: theme.textTheme.bodyMedium?.copyWith(color: muted)),
                        TextButton(
                          onPressed: _busy
                              ? null
                              : () => setState(() {
                                    _register = !_register;
                                    _error = null;
                                  }),
                          child: Text(_register ? 'Sign in' : 'Create an account'),
                        ),
                      ]),
                      if (!_editServer) ...[
                        const SizedBox(height: 24),
                        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                          Icon(Icons.router_outlined, size: 18, color: muted),
                          const SizedBox(width: 8),
                          Flexible(
                            child: Text(host == null || host.isEmpty ? _server.text : host,
                                overflow: TextOverflow.ellipsis,
                                style: theme.textTheme.bodySmall),
                          ),
                          TextButton(
                            onPressed: () => setState(() => _editServer = true),
                            child: const Text('Change'),
                          ),
                        ]),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  @override
  void dispose() {
    for (final c in [_server, _name, _email, _password, _confirm]) {
      c.dispose();
    }
    super.dispose();
  }
}
