import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/services.dart' show PlatformException;
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../api/api_client.dart';
import '../models.dart';
import '../photo_cache.dart';
import '../state/live_state.dart';
import '../theme.dart';
import 'enroll_dialog.dart' show EnrollSource;

/// Most photos sent in one enrollment (the backend and the unit accept 5).
const maxEnrollPhotos = 5;

/// Enrolls a driver from photos taken with this phone's camera or chosen from
/// its gallery. The photos go to the vehicle unit, which finds the face, checks
/// each photo and computes the same face data as an enrollment with its own
/// camera. Returns true (via Navigator.pop) when the face was enrolled.
class PhotoEnrollDialog extends StatefulWidget {
  const PhotoEnrollDialog(
      {super.key, required this.api, required this.live, required this.driver, required this.source});

  final ApiClient api;
  final LiveState live;
  final DriverProfile driver;
  final EnrollSource source;

  @override
  State<PhotoEnrollDialog> createState() => _PhotoEnrollDialogState();
}

enum _Phase { picking, sending, checking, success, failed }

class _PhotoEnrollDialogState extends State<PhotoEnrollDialog> {
  final _picker = ImagePicker();
  final _photos = <Uint8List>[];
  _Phase _phase = _Phase.picking;
  String? _error;
  EnrollmentUpdate? _result;
  StreamSubscription<EnrollmentUpdate>? _sub;
  Timer? _watchdog;
  bool _picking = false;

  bool get _canUseCamera => _picker.supportsImageSource(ImageSource.camera);
  int get _room => maxEnrollPhotos - _photos.length;

  @override
  void initState() {
    super.initState();
    _sub = widget.live.enrollment.where((u) => u.driverId == widget.driver.id && u.done).listen(_onResult);
    // Open the camera or gallery straight away: that is what the owner chose.
    WidgetsBinding.instance.addPostFrameCallback((_) => _add(widget.source));
  }

  @override
  void dispose() {
    _sub?.cancel();
    _watchdog?.cancel();
    super.dispose();
  }

  /// Photos are scaled down on the phone (the face is reduced to 112×112 on the
  /// unit anyway), which keeps the upload small and turns HEIC into JPEG.
  Future<void> _add(EnrollSource source) async {
    if (_picking || _room <= 0) return;
    setState(() {
      _picking = true;
      _error = null;
    });
    try {
      final List<XFile> picked;
      if (source == EnrollSource.phoneCamera) {
        final f = await _picker.pickImage(
            source: ImageSource.camera,
            preferredCameraDevice: CameraDevice.front,
            maxWidth: 1280,
            maxHeight: 1280,
            imageQuality: 85);
        picked = [if (f != null) f];
      } else if (_room == 1) {
        final f =
            await _picker.pickImage(source: ImageSource.gallery, maxWidth: 1280, maxHeight: 1280, imageQuality: 85);
        picked = [if (f != null) f];
      } else {
        picked = await _picker.pickMultiImage(maxWidth: 1280, maxHeight: 1280, imageQuality: 85, limit: _room);
      }
      final bytes = [for (final f in picked.take(_room)) await f.readAsBytes()];
      if (!mounted) return;
      setState(() => _photos.addAll(bytes.where((b) => b.isNotEmpty)));
    } on PlatformException catch (e) {
      if (!mounted) return;
      setState(() => _error = e.code.contains('denied')
          ? (source == EnrollSource.phoneCamera
              ? 'Camera access is off for this app. Turn it on in Settings, or choose photos from the gallery.'
              : 'Photo access is off for this app. Turn it on in Settings.')
          : 'Could not open the ${source == EnrollSource.phoneCamera ? 'camera' : 'gallery'}: ${e.message ?? e.code}');
    } catch (e) {
      if (mounted) setState(() => _error = 'Could not read the photo: $e');
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _enroll() async {
    setState(() {
      _phase = _Phase.sending;
      _error = null;
      _result = null;
    });
    try {
      await widget.api.post('/drivers/${widget.driver.id}/enroll-photos', {
        'photos': [for (final p in _photos) base64Encode(p)],
      });
      if (!mounted) return;
      setState(() => _phase = _Phase.checking);
      // The unit answers within seconds; silence means it went offline meanwhile.
      _watchdog?.cancel();
      _watchdog = Timer(const Duration(seconds: 45), () {
        if (_phase == _Phase.checking) {
          _fail('No answer from the vehicle unit. Check that it is online and try again.');
        }
      });
    } catch (e) {
      _fail(e.toString());
    }
  }

  void _onResult(EnrollmentUpdate u) {
    if (!mounted || _phase != _Phase.checking) return;
    _watchdog?.cancel();
    setState(() {
      _result = u;
      if (u.ok) {
        _phase = _Phase.success;
      } else {
        _phase = _Phase.failed;
        _error = u.error ?? 'Enrollment failed. Try other photos.';
      }
    });
  }

  void _fail(String msg) {
    _watchdog?.cancel();
    if (!mounted) return;
    setState(() {
      _phase = _Phase.failed;
      _error = msg;
    });
  }

  @override
  Widget build(BuildContext context) {
    final busy = _phase == _Phase.sending || _phase == _Phase.checking;
    final editable = _phase == _Phase.picking || _phase == _Phase.failed;
    return AlertDialog(
      title: Text('Enroll ${widget.driver.displayName}'),
      content: SizedBox(
        width: 380,
        child: SingleChildScrollView(
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            if (_phase == _Phase.success)
              ..._successView(context)
            else ...[
              _grid(editable),
              const SizedBox(height: 8),
              if (editable && _room > 0)
                Wrap(spacing: 8, runSpacing: 4, children: [
                  if (_canUseCamera)
                    OutlinedButton.icon(
                      onPressed: _picking ? null : () => _add(EnrollSource.phoneCamera),
                      icon: const Icon(Icons.photo_camera_outlined),
                      label: Text(_photos.isEmpty ? 'Take photo' : 'Take another'),
                    ),
                  OutlinedButton.icon(
                    onPressed: _picking ? null : () => _add(EnrollSource.gallery),
                    icon: const Icon(Icons.photo_library_outlined),
                    label: const Text('From gallery'),
                  ),
                ]),
              const SizedBox(height: 12),
              _status(context),
            ],
          ]),
        ),
      ),
      actions: [
        if (_phase == _Phase.success)
          FilledButton(onPressed: () => Navigator.pop(context, true), child: const Text('Done'))
        else ...[
          TextButton(onPressed: busy ? null : () => Navigator.pop(context, false), child: const Text('Cancel')),
          FilledButton.icon(
            onPressed: editable && _photos.isNotEmpty && !_picking ? _enroll : null,
            icon: busy
                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.how_to_reg_outlined),
            label: Text(busy ? 'Checking…' : (_phase == _Phase.failed ? 'Try again' : 'Enroll')),
          ),
        ],
      ],
    );
  }

  /// The chosen photos; a photo the unit could not use is marked with why.
  Widget _grid(bool editable) {
    if (_photos.isEmpty) {
      return Container(
        height: 140,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerHighest,
          borderRadius: BorderRadius.circular(8),
        ),
        child: _picking
            ? const CircularProgressIndicator()
            : Icon(Icons.add_a_photo_outlined, size: 48, color: Theme.of(context).colorScheme.onSurfaceVariant),
      );
    }
    final rejected = {for (final (i, why) in _result?.rejected ?? const <(int, String)>[]) i: why};
    return GridView.count(
      crossAxisCount: 3,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 6,
      crossAxisSpacing: 6,
      children: [
        for (var i = 0; i < _photos.length; i++)
          Stack(fit: StackFit.expand, children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.memory(_photos[i], fit: BoxFit.cover, gaplessPlayback: true),
            ),
            if (rejected.containsKey(i))
              Tooltip(
                message: rejected[i]!,
                child: Container(
                  decoration: BoxDecoration(
                    color: criticalColor.withValues(alpha: 0.55),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: const Icon(Icons.block, color: Colors.white, size: 32),
                ),
              ),
            if (editable)
              Positioned(
                top: 2,
                right: 2,
                child: IconButton.filledTonal(
                  visualDensity: VisualDensity.compact,
                  iconSize: 16,
                  tooltip: 'Remove',
                  onPressed: () => setState(() {
                    _photos.removeAt(i);
                    _result = null; // the marks were for the old list
                  }),
                  icon: const Icon(Icons.close),
                ),
              ),
          ]),
      ],
    );
  }

  Widget _status(BuildContext context) {
    switch (_phase) {
      case _Phase.picking:
        return _banner(
            Icons.tips_and_updates_outlined,
            null,
            "Use clear photos of ${widget.driver.displayName}'s face: alone in the photo, looking at the "
            'camera, in good light, no sunglasses. 2 to 5 photos make recognition more reliable.'
            '${_error == null ? '' : '\n\n$_error'}');
      case _Phase.sending:
        return _banner(Icons.cloud_upload_outlined, null, 'Sending the photos to the vehicle unit…');
      case _Phase.checking:
        return _banner(Icons.face_retouching_natural, null, 'The vehicle unit is reading the face in the photos…');
      case _Phase.failed:
        final reasons = _result?.rejected ?? const <(int, String)>[];
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          _banner(Icons.error_outline, criticalColor, _error ?? 'Enrollment failed.'),
          if (reasons.isNotEmpty) ...[
            const SizedBox(height: 8),
            for (final (i, why) in reasons) Text('Photo ${i + 1}: $why', style: Theme.of(context).textTheme.bodySmall),
          ],
          const SizedBox(height: 8),
          Text('Remove the marked photos or add better ones, then try again.',
              style: Theme.of(context).textTheme.bodySmall),
        ]);
      case _Phase.success:
        return const SizedBox.shrink();
    }
  }

  List<Widget> _successView(BuildContext context) {
    final r = _result!;
    final photo = PhotoCache.tryDecode(r.photo);
    return [
      AspectRatio(
        aspectRatio: 4 / 3,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: Container(
            color: Colors.black,
            alignment: Alignment.center,
            child: photo != null
                ? Image.memory(photo, fit: BoxFit.contain)
                : const Icon(Icons.check_circle, color: safeColor, size: 72),
          ),
        ),
      ),
      const SizedBox(height: 12),
      _banner(
          Icons.check_circle,
          safeColor,
          "${widget.driver.displayName}'s face is registered from ${r.used} of ${_photos.length} "
          'photo${_photos.length == 1 ? '' : 's'}. The unit will now recognise them. If it does not recognise '
          'them reliably in the car, enroll again with the vehicle camera.'),
      if (r.rejected.isNotEmpty) ...[
        const SizedBox(height: 8),
        for (final (i, why) in r.rejected)
          Text('Photo ${i + 1} not used: $why', style: Theme.of(context).textTheme.bodySmall),
      ],
    ];
  }

  Widget _banner(IconData icon, Color? color, String text) => Container(
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: color == null ? Theme.of(context).colorScheme.surfaceContainerHighest : tint(context, color),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, color: color == null ? null : readable(context, color)),
          const SizedBox(width: 10),
          Expanded(child: Text(text)),
        ]),
      );
}
