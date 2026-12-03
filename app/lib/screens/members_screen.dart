import 'package:material_ui/material_ui.dart';
import 'package:provider/provider.dart';

import '../api/api_client.dart';
import '../widgets.dart';

/// Owner only (FR5.4, Module 5 FE-3): family members and guests who may use the
/// app for this vehicle. Family members see everything and can start/stop
/// detection and open the live camera; guests can only look. The owner resets a
/// member's forgotten password here.
class MembersScreen extends StatefulWidget {
  const MembersScreen({super.key});

  @override
  State<MembersScreen> createState() => _MembersScreenState();
}

class _Member {
  _Member.fromJson(Map<String, dynamic> j)
      : id = j['id'],
        name = j['name'],
        email = j['email'],
        role = j['role'],
        isActive = j['isActive'] ?? true;

  final String id, name, email, role;
  final bool isActive;
}

class _MembersScreenState extends State<MembersScreen> {
  List<_Member>? _members;
  String? _error;

  ApiClient get _api => context.read<ApiClient>();

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await _api.get('/users/members') as List;
      if (mounted) setState(() => _members = [for (final j in list) _Member.fromJson(j as Map<String, dynamic>)]);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _run(Future<void> Function() action, String done) async {
    try {
      await action();
      await _load();
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(done)));
    } catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  Future<void> _add() async {
    final result = await showDialog<Map<String, String>>(context: context, builder: (_) => const _AddMemberDialog());
    if (result == null) return;
    await _run(() => _api.post('/users/members', result), '${result['name']} can now sign in');
  }

  Future<void> _resetPassword(_Member m) async {
    final password = await showDialog<String>(
      context: context,
      builder: (_) => _NewPasswordDialog(title: 'New password for ${m.name}'),
    );
    if (password == null) return;
    await _run(() => _api.patch('/users/members/${m.id}', {'password': password}),
        'Password changed. Tell ${m.name} the new password; their other devices are signed out.');
  }

  Future<void> _remove(_Member m) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Remove ${m.name}?'),
        content: const Text('They will no longer be able to sign in to this vehicle.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Remove')),
        ],
      ),
    );
    if (ok == true) await _run(() => _api.delete('/users/members/${m.id}'), '${m.name} removed');
  }

  @override
  Widget build(BuildContext context) {
    final members = _members;
    return Scaffold(
      appBar: AppBar(title: const Text('Family & guests')),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 32),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 0, 4, 16),
              child: Text(
                  'Family members see everything, get alerts, and can start or stop detection and watch the live '
                  'camera. Guests can only look. Only you can change settings.',
                  style: Theme.of(context).textTheme.bodySmall),
            ),
            if (_error != null) Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
            if (members == null && _error == null)
              const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())),
            if (members != null)
              Group(children: [
                for (final m in members)
                  ListTile(
                    minVerticalPadding: 12,
                    leading: Opacity(opacity: m.isActive ? 1 : 0.45, child: Avatar(name: m.name)),
                    title: Text(m.name),
                    subtitle: Text('${m.email}\n${m.role == 'family' ? 'Family member' : 'Guest'}'
                        '${m.isActive ? '' : ' · sign-in switched off'}'),
                    trailing: PopupMenuButton<String>(
                      icon: const Icon(Icons.more_horiz),
                      onSelected: (v) => switch (v) {
                        'role' => _run(
                            () => _api.patch('/users/members/${m.id}', {'role': m.role == 'family' ? 'guest' : 'family'}),
                            'Role changed'),
                        'active' => _run(() => _api.patch('/users/members/${m.id}', {'isActive': !m.isActive}),
                            m.isActive ? '${m.name} can no longer sign in' : '${m.name} can sign in again'),
                        'password' => _resetPassword(m),
                        'remove' => _remove(m),
                        _ => null,
                      },
                      itemBuilder: (_) => [
                        PopupMenuItem(value: 'role', child: Text(m.role == 'family' ? 'Make guest' : 'Make family member')),
                        PopupMenuItem(value: 'active', child: Text(m.isActive ? 'Switch off sign-in' : 'Allow sign-in')),
                        const PopupMenuItem(value: 'password', child: Text('Reset password')),
                        const PopupMenuItem(value: 'remove', child: Text('Remove')),
                      ],
                    ),
                  ),
                if (members.isEmpty)
                  const ListTile(
                    title: Text('Nobody added yet'),
                    subtitle: Text('Give a family member or guest their own sign-in.'),
                  ),
                AddRow(icon: Icons.person_add_alt, label: 'Add person', onTap: _add),
              ]),
          ],
        ),
      ),
    );
  }
}

class _AddMemberDialog extends StatefulWidget {
  const _AddMemberDialog();

  @override
  State<_AddMemberDialog> createState() => _AddMemberDialogState();
}

class _AddMemberDialogState extends State<_AddMemberDialog> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController(), _email = TextEditingController(), _password = TextEditingController();
  String _role = 'family';

  @override
  void dispose() {
    for (final c in [_name, _email, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Add a family member or guest'),
      content: Form(
        key: _form,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            TextFormField(
              controller: _name,
              decoration: const InputDecoration(labelText: 'Name'),
              textCapitalization: TextCapitalization.words,
              validator: (v) => (v ?? '').trim().isEmpty ? 'Enter a name' : null,
            ),
            TextFormField(
              controller: _email,
              decoration: const InputDecoration(labelText: 'Email (their sign-in)'),
              keyboardType: TextInputType.emailAddress,
              validator: (v) =>
                  RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]+$').hasMatch((v ?? '').trim()) ? null : 'Enter a valid email',
            ),
            TextFormField(
              controller: _password,
              decoration: const InputDecoration(labelText: 'Password for them', helperText: 'At least 8 characters'),
              validator: (v) => (v ?? '').length < 8 ? 'At least 8 characters' : null,
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'family', label: Text('Family'), icon: Icon(Icons.family_restroom)),
                ButtonSegment(value: 'guest', label: Text('Guest'), icon: Icon(Icons.person_outline)),
              ],
              selected: {_role},
              onSelectionChanged: (v) => setState(() => _role = v.first),
            ),
          ]),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          onPressed: () {
            if (!_form.currentState!.validate()) return;
            Navigator.pop(context, {
              'name': _name.text.trim(),
              'email': _email.text.trim(),
              'password': _password.text,
              'role': _role,
            });
          },
          child: const Text('Add'),
        ),
      ],
    );
  }
}

/// Asks for a new password twice. Returns it, or null when cancelled.
class _NewPasswordDialog extends StatefulWidget {
  const _NewPasswordDialog({required this.title});
  final String title;

  @override
  State<_NewPasswordDialog> createState() => _NewPasswordDialogState();
}

class _NewPasswordDialogState extends State<_NewPasswordDialog> {
  final _form = GlobalKey<FormState>();
  final _a = TextEditingController(), _b = TextEditingController();

  @override
  void dispose() {
    _a.dispose();
    _b.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.title),
      content: Form(
        key: _form,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          TextFormField(
            controller: _a,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'New password'),
            validator: (v) => (v ?? '').length < 8 ? 'At least 8 characters' : null,
          ),
          TextFormField(
            controller: _b,
            obscureText: true,
            decoration: const InputDecoration(labelText: 'Repeat it'),
            validator: (v) => v != _a.text ? 'Passwords do not match' : null,
          ),
        ]),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(
          onPressed: () {
            if (_form.currentState!.validate()) Navigator.pop(context, _a.text);
          },
          child: const Text('Save'),
        ),
      ],
    );
  }
}
